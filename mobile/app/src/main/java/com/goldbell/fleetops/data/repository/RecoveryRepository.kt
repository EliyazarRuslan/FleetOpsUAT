package com.goldbell.fleetops.data.repository

import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.data.network.IssueRecoveryVoucherRequest
import com.goldbell.fleetops.data.network.RecoveryDetailDto
import com.goldbell.fleetops.data.network.RecoveryDto
import com.goldbell.fleetops.data.network.TowDispatchDto
import com.goldbell.fleetops.data.network.TowDispatchRequest
import com.goldbell.fleetops.data.network.TowVendorDto
import com.goldbell.fleetops.data.network.VoucherDto
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for the Recoveries feature. Wraps [ApiService] calls in
 * [Result], converting [com.goldbell.fleetops.data.network.ApiEnvelope]
 * envelopes to plain payloads via [unwrap].
 */
@Singleton
class RecoveryRepository @Inject constructor(
    private val api: ApiService,
) {

    suspend fun list(): Result<List<RecoveryDto>> = runCatching {
        api.listRecoveries().unwrap()
    }

    suspend fun get(id: String): Result<RecoveryDetailDto> = runCatching {
        api.getRecovery(id).unwrap()
    }

    suspend fun listTowVendors(): Result<List<TowVendorDto>> = runCatching {
        api.listTowVendors().unwrap()
    }

    suspend fun dispatchTow(
        recoveryId: String,
        vendorId: String,
        destination: String? = null,
        notes: String? = null,
    ): Result<TowDispatchDto> = runCatching {
        api.dispatchTow(
            id = recoveryId,
            body = TowDispatchRequest(
                vendorId = vendorId,
                destination = destination,
                notes = notes,
            ),
        ).unwrap()
    }

    suspend fun issueVoucher(
        recoveryId: String,
        amount: Double? = null,
        customerName: String? = null,
        customerCode: String? = null,
        vehicleId: String? = null,
        validUntil: String? = null,
        notes: String? = null,
    ): Result<VoucherDto> = runCatching {
        api.issueRecoveryVoucher(
            id = recoveryId,
            body = IssueRecoveryVoucherRequest(
                amount = amount,
                customerName = customerName,
                customerCode = customerCode,
                vehicleId = vehicleId,
                validUntil = validUntil,
                notes = notes,
            ),
        ).unwrap()
    }
}
