package com.goldbell.fleetops.data.repository

import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.data.network.VoidRequest
import com.goldbell.fleetops.data.network.VoucherDto
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for the Vouchers feature. Each method returns a [Result] so
 * callers (ViewModels) can react to success/failure without `try/catch`.
 */
@Singleton
class VoucherRepository @Inject constructor(
    private val api: ApiService,
) {

    suspend fun list(
        type: String? = null,
        status: String? = null,
        limit: Int = 50,
    ): Result<List<VoucherDto>> = runCatching {
        api.listVouchers(type = type, status = status, limit = limit).unwrap()
    }

    suspend fun send(id: String): Result<VoucherDto> = runCatching {
        api.sendVoucher(id).unwrap()
    }

    suspend fun redeem(id: String): Result<VoucherDto> = runCatching {
        api.redeemVoucher(id).unwrap()
    }

    suspend fun void(id: String, reason: String): Result<VoucherDto> = runCatching {
        api.voidVoucher(id, VoidRequest(reason = reason)).unwrap()
    }
}
