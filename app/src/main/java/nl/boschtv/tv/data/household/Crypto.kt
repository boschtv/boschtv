package nl.boschtv.tv.data.household

import com.google.crypto.tink.subtle.X25519
import java.security.GeneralSecurityException
import java.security.MessageDigest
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

/** The code a provider login is found by. It finds a household and never opens it. Slow on purpose: about a second. */
fun loginCode(host: String, username: String, password: String): String {
    val mac = mac(listOf(serverName(host), username.trim(), password.trim()).joinToString(NUL).toByteArray())
    // PBKDF2, of which one block is enough.
    var u = mac.doFinal("boschtv sync login 1".toByteArray() + byteArrayOf(0, 0, 0, 1))
    val out = u.copyOf(16)
    repeat(LOGIN_ROUNDS - 1) {
        u = mac.doFinal(u)
        for (i in out.indices) out[i] = (out[i].toInt() xor u[i].toInt()).toByte()
    }
    return toBase64(out)
}

class KeyPair(val secretKey: ByteArray, val publicKey: ByteArray)

/** The one thing Android itself cannot do before version 13. In one place, so that it is easy to replace. */
private object Curve {
    fun publicOf(secret: ByteArray): ByteArray = X25519.publicFromPrivate(secret)

    /** Throws for a public key made to give a known answer. */
    fun shared(secret: ByteArray, theirs: ByteArray): ByteArray =
        X25519.computeSharedSecret(secret, theirs).also { s ->
            if (s.all { it == 0.toByte() }) throw GeneralSecurityException("not a real public key")
        }
}

fun keyPair(secret: ByteArray = random(32)): KeyPair = KeyPair(secret, Curve.publicOf(secret))

private const val JOIN = "boschtv sync join 1"

/** "K7QM-2XWD": shown on both screens, and made from the new device's public key, so the server cannot swap that key. */
fun joinCode(publicKey: ByteArray): String =
    toBase32(MessageDigest.getInstance("SHA-256").digest(JOIN.toByteArray() + publicKey).copyOf(5))

fun showCode(code: String): String = code.chunked(4).joinToString("-")

private fun joinKey(mySecret: ByteArray, theirs: ByteArray, newOne: ByteArray, oldOne: ByteArray): ByteArray =
    mac(Curve.shared(mySecret, theirs)).doFinal(JOIN.toByteArray() + newOne + oldOne)

class Wrapped(val publicKey: ByteArray, val wrapped: ByteArray)

/** On the device that is in: the household key, locked so that only the new one can open it. */
fun wrapForJoin(householdKey: ByteArray, newOne: ByteArray, me: KeyPair = keyPair(), nonce: ByteArray = random(NONCE)): Wrapped =
    Wrapped(me.publicKey, seal(joinKey(me.secretKey, newOne, newOne, me.publicKey), householdKey, "join", nonce))

/** On the new device. */
fun unwrapJoin(wrapped: ByteArray, oldOne: ByteArray, me: KeyPair): ByteArray? = try {
    open(joinKey(me.secretKey, oldOne, me.publicKey, oldOne), wrapped, "join")
} catch (_: GeneralSecurityException) {
    null
}

/** 24 characters: 120 bits, far too many to guess, so no slow hash is needed. */
fun newRecoveryCode(bytes: ByteArray = random(15)): String = toBase32(bytes)

/** What the server finds a recovery by ([id]) and what opens the household key it keeps ([key], never sent). */
class Recovery(code: String) {
    private val base = cleanCode(code).toByteArray()
    val id: String = toBase64(mac(base, "boschtv sync recovery id 1").copyOf(16))
    val key: ByteArray = mac(base, "boschtv sync recovery key 1")
}
