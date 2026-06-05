package com.goldbell.fleetops.data.repository

import com.goldbell.fleetops.data.network.ApiEnvelope

/**
 * Unwraps an [ApiEnvelope] to its payload, throwing if the envelope did not
 * report success or did not carry a data payload. Intended for use inside
 * `runCatching { ... }` blocks in repositories so the caller receives a
 * structured [Result] rather than a raw exception.
 */
internal fun <T> ApiEnvelope<T>.unwrap(): T {
    if (!success || data == null) {
        throw IllegalStateException(error ?: "API returned no data")
    }
    return data
}
