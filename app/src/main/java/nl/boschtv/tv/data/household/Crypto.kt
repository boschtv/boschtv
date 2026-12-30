package nl.boschtv.tv.data.household

import java.security.GeneralSecurityException
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The keys and codes of a household, the same as sync/format/crypto.ts (contracts/sync/format.json has examples
 * that both are tested with). See sync/README.md for the whole story.
 */
private const val LOGIN_ROUNDS = 100_000
private const val NONCE = 12
private const val TAG = 16

private val source = SecureRandom()

fun random(n: Int): ByteArray = ByteArray(n).also(source::nextBytes)

private fun mac(key: ByteArray): Mac =
    // An empty key counts as zeros, which SecretKeySpec has to be told.
    Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(if (key.isEmpty()) ByteArray(1) else key, "HmacSHA256")) }

private fun mac(key: ByteArray, label: String): ByteArray = mac(key).doFinal(label.toByteArray())

private fun cipher(mode: Int, key: ByteArray, nonce: ByteArray, about: String): Cipher =
    Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG * 8, nonce))
        updateAAD(about.toByteArray())
    }

/** [plain] locked with [key]: nonce, ciphertext and tag. [about] is not hidden, but has to be the same when opening. */
fun seal(key: ByteArray, plain: ByteArray, about: String, nonce: ByteArray = random(NONCE)): ByteArray =
    nonce + cipher(Cipher.ENCRYPT_MODE, key, nonce, about).doFinal(plain)

/** Null when it was changed, or locked with another key or for something else. */
fun open(key: ByteArray, sealed: ByteArray, about: String): ByteArray? {
    if (sealed.size < NONCE + TAG) return null
    return try {
        cipher(Cipher.DECRYPT_MODE, key, sealed.copyOf(NONCE), about).doFinal(sealed, NONCE, sealed.size - NONCE)
    } catch (_: GeneralSecurityException) {
        null
    }
}

/** What a household key is used for: one key to lock with, one to make item ids with. */
class HouseholdKeys(key: ByteArray) {
    val lock: ByteArray = mac(key, "boschtv sync lock 1")
    val ids: ByteArray = mac(key, "boschtv sync ids 1")
}

/** The id of an item on the server: the same on every device of the household, and it says nothing about [name]. */
fun itemId(ids: ByteArray, name: String): String = toBase64(mac(ids, name).copyOf(16))

/** "HTTP://Example.com:80/" and "example.com" are one server. */
fun serverName(host: String): String {
    var s = host.trim().lowercase()
    s = if (s.startsWith("https://")) s.drop(8) else s.removePrefix("http://")
    val end = s.indexOfAny(charArrayOf('/', '?', '#'))
    if (end >= 0) s = s.take(end)
    return if (s.endsWith(":80")) s.dropLast(3) else s.removeSuffix(":443")
}

/**
 * What a provider login gives: [code] finds the household on the server, and [key], which is never sent, opens the
 * household key kept with it. So whoever has the login can come in.
 */
class LoginKeys(val code: String, val key: ByteArray)

/** Slow on purpose: about a second. */
fun loginKeys(host: String, username: String, password: String): LoginKeys {
    val mac = mac(listOf(serverName(host), username.trim(), password.trim()).joinToString(NUL).toByteArray())
    // PBKDF2, of which one block is enough.
    var u = mac.doFinal("boschtv sync login 1".toByteArray() + byteArrayOf(0, 0, 0, 1))
    val out = u.copyOf()
    repeat(LOGIN_ROUNDS - 1) {
        u = mac.doFinal(u)
        for (i in out.indices) out[i] = (out[i].toInt() xor u[i].toInt()).toByte()
    }
    return LoginKeys(toBase64(out.copyOf(16)), mac(out.copyOfRange(16, 32), "boschtv sync login key 1"))
}

/** The household key, locked for whoever has the login. */
fun wrapForLogin(loginKey: ByteArray, householdKey: ByteArray, nonce: ByteArray = random(NONCE)): ByteArray =
    seal(loginKey, householdKey, "login", nonce)

fun unwrapLogin(loginKey: ByteArray, wrapped: ByteArray): ByteArray? = open(loginKey, wrapped, "login")

fun showCode(code: String): String = code.chunked(4).joinToString("-")

/** 24 characters: 120 bits, far too many to guess, so no slow hash is needed. */
fun newRecoveryCode(bytes: ByteArray = random(15)): String = toBase32(bytes)

/** What the server finds a recovery by ([id]) and what opens the household key it keeps ([key], never sent). */
class Recovery(code: String) {
    private val base = cleanCode(code).toByteArray()
    val id: String = toBase64(mac(base, "boschtv sync recovery id 1").copyOf(16))
    val key: ByteArray = mac(base, "boschtv sync recovery key 1")
}
