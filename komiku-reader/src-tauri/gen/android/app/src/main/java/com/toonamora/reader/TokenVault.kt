package com.toonamora.reader

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Keeps the Cloudflare Tunnel token after the user enters `kunci <token>`.
 *
 * The token is validated before it is stored, kept in memory while the reader
 * runs, and sealed with an Android Keystore AES-GCM key for restarts and app
 * updates. It is never written as plain text, bundled in the APK, or fetched
 * from a public release. [lock] removes both the in-memory copy and the
 * Keystore-sealed copy.
 */
internal object TokenVault {
  private const val PREFS = "toonamora_tunnel"
  private const val PREF_TOKEN = "token"
  private const val KEY_ALIAS = "toonamora_tunnel_token"
  private const val LEGACY_NODE_DIR = "node"
  private const val LEGACY_VAULT_FILE = "vault.json"
  private const val MIN_TOKEN_LENGTH = 20
  private const val MAX_TOKEN_LENGTH = 4096
  private val lock = Any()

  @Volatile
  private var tokenBytes: ByteArray? = null

  @Volatile
  private var legacyVaultChecked = false

  fun isUnlocked(): Boolean = synchronized(lock) { tokenBytes != null }

  fun isValidToken(value: String): Boolean {
    if (value.length !in MIN_TOKEN_LENGTH..MAX_TOKEN_LENGTH) return false
    return value.all { ch ->
      ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9' ||
        ch == '+' || ch == '/' || ch == '=' || ch == '_' || ch == '-'
    }
  }

  /** Restores the Keystore-sealed token after a process restart or update. */
  fun restore(context: Context) {
    cleanupLegacyVault(context)
    synchronized(lock) { if (tokenBytes != null) return }
    val decoded = try {
      readPersisted(context)
    } catch (_: Throwable) {
      null
    } ?: return
    val text = try {
      String(decoded, Charsets.UTF_8)
    } catch (_: Throwable) {
      decoded.fill(0)
      clearPersisted(context)
      return
    }
    if (!isValidToken(text)) {
      decoded.fill(0)
      clearPersisted(context)
      return
    }
    synchronized(lock) {
      if (tokenBytes == null) {
        tokenBytes = decoded
      } else {
        decoded.fill(0)
      }
    }
  }

  /**
   * Validates a Cloudflare Tunnel token, stores it in memory, and seals it
   * with Android Keystore. Returns null on success or a short, user-facing
   * error. No network request or download happens here.
   */
  fun unlock(context: Context, input: String): String? {
    val token = input.trim()
    if (token.isEmpty()) return "kunci kosong"
    if (!isValidToken(token)) return "token tidak valid"

    cleanupLegacyVault(context)
    val decoded = token.toByteArray(Charsets.UTF_8)
    synchronized(lock) {
      tokenBytes?.fill(0)
      tokenBytes = decoded
    }
    persistQuietly(context)
    return null
  }

  /** Returns the token for cloudflared; throws when no token is stored. */
  fun token(context: Context): String {
    restore(context)
    val current = synchronized(lock) { tokenBytes }
      ?: throw IllegalStateException("tunnel terkunci; masukkan token lewat pencarian")
    return String(current, Charsets.UTF_8)
  }

  fun lock(context: Context) {
    clearPersisted(context)
    synchronized(lock) {
      tokenBytes?.fill(0)
      tokenBytes = null
    }
  }

  private fun cleanupLegacyVault(context: Context) {
    if (legacyVaultChecked) return
    legacyVaultChecked = true
    try {
      val dir = File(context.filesDir, LEGACY_NODE_DIR)
      File(dir, LEGACY_VAULT_FILE).delete()
      File(dir, "$LEGACY_VAULT_FILE.tmp").delete()
    } catch (_: Throwable) {
    }
  }

  private fun persistQuietly(context: Context) {
    val snapshot = synchronized(lock) { tokenBytes?.copyOf() } ?: return
    try {
      persist(context, snapshot)
    } catch (_: Throwable) {
      // A device without a usable Keystore still works for this process; it
      // just asks for the token again after a restart.
      clearPersisted(context)
    } finally {
      snapshot.fill(0)
    }
  }

  private fun readPersisted(context: Context): ByteArray? {
    val encoded = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .getString(PREF_TOKEN, null) ?: return null
    val payload = try {
      Base64.decode(encoded, Base64.NO_WRAP)
    } catch (_: IllegalArgumentException) {
      clearPersisted(context)
      return null
    }
    if (payload.size < 1 + 12 + 16) {
      clearPersisted(context)
      return null
    }
    val ivSize = payload[0].toInt() and 0xFF
    if (ivSize !in 12..16 || payload.size <= 1 + ivSize + 16) {
      clearPersisted(context)
      return null
    }
    val iv = payload.copyOfRange(1, 1 + ivSize)
    val sealed = payload.copyOfRange(1 + ivSize, payload.size)
    return try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, keystoreKey(), GCMParameterSpec(128, iv))
      cipher.doFinal(sealed)
    } catch (_: Throwable) {
      // Key invalidated (data cleared/restored) or ciphertext corrupt.
      clearPersisted(context)
      null
    }
  }

  private fun persist(context: Context, decoded: ByteArray) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, keystoreKey())
    val iv = cipher.iv
    val sealed = cipher.doFinal(decoded)
    val payload = ByteArray(1 + iv.size + sealed.size)
    payload[0] = iv.size.toByte()
    System.arraycopy(iv, 0, payload, 1, iv.size)
    System.arraycopy(sealed, 0, payload, 1 + iv.size, sealed.size)
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .putString(PREF_TOKEN, Base64.encodeToString(payload, Base64.NO_WRAP))
      .commit()
  }

  private fun clearPersisted(context: Context) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .remove(PREF_TOKEN)
      .apply()
  }

  @Synchronized
  private fun keystoreKey(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let {
      return it.secretKey
    }
    val generator = KeyGenerator.getInstance(
      KeyProperties.KEY_ALGORITHM_AES,
      "AndroidKeyStore",
    )
    generator.init(
      KeyGenParameterSpec.Builder(
        KEY_ALIAS,
        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
      )
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build(),
    )
    return generator.generateKey()
  }
}
