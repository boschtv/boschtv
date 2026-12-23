package nl.boschtv.tv.player

import android.net.Uri
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener

/** How large the files are that the player opens, as their server says while they load: no request of its own. */
@UnstableApi
class FileSizes : TransferListener {
    private val sizes = java.util.concurrent.ConcurrentHashMap<Uri, Long>()

    /** Bytes; 0 when the server did not say. */
    fun of(uri: Uri): Long = sizes[uri] ?: 0L

    override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
    override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
        val headers = (source as? HttpDataSource)?.responseHeaders ?: return
        fun header(name: String) = headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value?.firstOrNull()
        size(header("Content-Range"), header("Content-Length"), dataSpec.position)?.let { sizes[dataSpec.uri] = it }
    }
    override fun onBytesTransferred(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) = Unit
    override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit

    companion object {
        /** "bytes 100-999/1000", else "Content-Length: 1000" of a file read from its start ([from] 0). */
        fun size(range: String?, length: String?, from: Long): Long? =
            (range?.substringAfter('/', "")?.trim()?.toLongOrNull() ?: length?.trim()?.toLongOrNull()?.takeIf { from == 0L })?.takeIf { it > 0 }
    }
}
