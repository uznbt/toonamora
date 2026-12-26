package com.toonamora.reader

/**
 * Concrete launcher entry points. Each theme owns one activity so the
 * manifest can give it the celebration icon and matching splash theme without
 * relying on activity-alias, which cannot override android:theme. Only the
 * entry for today's local date stays enabled; CelebrationIcons.sync handles
 * the switch.
 */
class MainActivityDefault : MainActivity()

class MainActivityNatal : MainActivity()

class MainActivityTahunBaru : MainActivity()

class MainActivityValentine : MainActivity()

class MainActivityImlek : MainActivity()

class MainActivityRamadan : MainActivity()

class MainActivityIdulFitri : MainActivity()

class MainActivityHutRi : MainActivity()

class MainActivityHalloween : MainActivity()
