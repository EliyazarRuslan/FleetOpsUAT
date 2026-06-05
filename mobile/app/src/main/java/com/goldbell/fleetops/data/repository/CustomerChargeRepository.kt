package com.goldbell.fleetops.data.repository

import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.data.network.CustomerChargeDto
import com.goldbell.fleetops.data.network.MarkPaidRequest
import com.goldbell.fleetops.data.network.ReasonRequest
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for the Customer Charges feature. All methods are `suspend` and
 * return [Result] so ViewModels can branch on success/failure.
 */
@Singleton
class CustomerChargeRepository @Inject constructor(
    private val api: ApiService,
) {

    suspend fun list(
        status: String? = null,
        customerCode: String? = null,
        limit: Int = 50,
    ): Result<List<CustomerChargeDto>> = runCatching {
        api.listCustomerCharges(
            status = status,
            customerCode = customerCode,
            limit = limit,
        ).unwrap()
    }

    suspend fun send(id: String): Result<CustomerChargeDto> = runCatching {
        api.sendCustomerCharge(id).unwrap()
    }

    suspend fun markPaid(
        id: String,
        paidAt: String? = null,
    ): Result<CustomerChargeDto> = runCatching {
        api.markCustomerChargePaid(id, MarkPaidRequest(paidAt = paidAt)).unwrap()
    }

    suspend fun waive(id: String, reason: String): Result<CustomerChargeDto> = runCatching {
        api.waiveCustomerCharge(id, ReasonRequest(reason = reason)).unwrap()
    }

    suspend fun dispute(id: String, reason: String): Result<CustomerChargeDto> = runCatching {
        api.disputeCustomerCharge(id, ReasonRequest(reason = reason)).unwrap()
    }
}
