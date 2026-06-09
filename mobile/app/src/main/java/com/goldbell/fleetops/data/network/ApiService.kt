package com.goldbell.fleetops.data.network

import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Multipart
import retrofit2.http.POST
import retrofit2.http.Part
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Retrofit API surface for the Fleet Ops mobile app.
 *
 * Only `login` is wired up by this agent. Assignments, form submission,
 * photo upload and device registration are declared as stubs so other
 * agents can depend on the same `ApiService` instance without having to
 * re-declare it.
 */
interface ApiService {

    @POST("api/mobile/auth/login")
    suspend fun login(
        @Body request: LoginRequest,
    ): Response<LoginResponse>

    @POST("api/mobile/auth/sso")
    suspend fun ssoLogin(
        @Body request: SsoLoginRequest,
    ): Response<LoginResponse>

    // TODO: wire up in assignments/form agents
    @GET("api/mobile/assignments")
    suspend fun getAssignments(): Response<ApiEnvelope<List<AssignmentDto>>>

    // TODO: wire up in assignments/form agents
    @POST("api/mobile/assignments/{id}/report")
    suspend fun submitReport(
        @Path("id") assignmentId: String,
        @Body request: BreakdownReportRequest,
    ): Response<ApiEnvelope<BreakdownReportResponse>>

    @POST("api/mobile/detailing-reports")
    suspend fun submitDetailingReport(
        @Body request: DetailingReportRequest,
    ): Response<ApiEnvelope<DetailingReportResponse>>

    @Multipart
    @POST("api/mobile/photos")
    suspend fun uploadPhoto(
        @Part photo: MultipartBody.Part,
        @Part("reportId") reportId: RequestBody,
    ): Response<ApiEnvelope<String>>

    // TODO: wire up in push agent
    @POST("api/mobile/devices")
    suspend fun registerDevice(
        @Body request: DeviceRegisterRequest,
    ): Response<ApiEnvelope<Unit>>

    // --- Recoveries -----------------------------------------------------

    @GET("api/mobile/recoveries")
    suspend fun listRecoveries(): ApiEnvelope<List<RecoveryDto>>

    @GET("api/mobile/recoveries/{id}")
    suspend fun getRecovery(@Path("id") id: String): ApiEnvelope<RecoveryDetailDto>

    @GET("api/mobile/tow-vendors")
    suspend fun listTowVendors(): ApiEnvelope<List<TowVendorDto>>

    @POST("api/mobile/recoveries/{id}/tow-dispatch")
    suspend fun dispatchTow(
        @Path("id") id: String,
        @Body body: TowDispatchRequest,
    ): ApiEnvelope<TowDispatchDto>

    @POST("api/mobile/recoveries/{id}/issue-voucher")
    suspend fun issueRecoveryVoucher(
        @Path("id") id: String,
        @Body body: IssueRecoveryVoucherRequest,
    ): ApiEnvelope<VoucherDto>

    // --- Vouchers -------------------------------------------------------

    @GET("api/mobile/vouchers")
    suspend fun listVouchers(
        @Query("type") type: String? = null,
        @Query("status") status: String? = null,
        @Query("limit") limit: Int = 50,
    ): ApiEnvelope<List<VoucherDto>>

    @POST("api/mobile/vouchers/{id}/send")
    suspend fun sendVoucher(@Path("id") id: String): ApiEnvelope<VoucherDto>

    @POST("api/mobile/vouchers/{id}/redeem")
    suspend fun redeemVoucher(@Path("id") id: String): ApiEnvelope<VoucherDto>

    @POST("api/mobile/vouchers/{id}/void")
    suspend fun voidVoucher(
        @Path("id") id: String,
        @Body body: VoidRequest,
    ): ApiEnvelope<VoucherDto>

    // --- Customer charges ----------------------------------------------

    @GET("api/mobile/customer-charges")
    suspend fun listCustomerCharges(
        @Query("status") status: String? = null,
        @Query("customerCode") customerCode: String? = null,
        @Query("limit") limit: Int = 50,
    ): ApiEnvelope<List<CustomerChargeDto>>

    @POST("api/mobile/customer-charges/{id}/send")
    suspend fun sendCustomerCharge(@Path("id") id: String): ApiEnvelope<CustomerChargeDto>

    @POST("api/mobile/customer-charges/{id}/paid")
    suspend fun markCustomerChargePaid(
        @Path("id") id: String,
        @Body body: MarkPaidRequest,
    ): ApiEnvelope<CustomerChargeDto>

    @POST("api/mobile/customer-charges/{id}/waive")
    suspend fun waiveCustomerCharge(
        @Path("id") id: String,
        @Body body: ReasonRequest,
    ): ApiEnvelope<CustomerChargeDto>

    @POST("api/mobile/customer-charges/{id}/dispute")
    suspend fun disputeCustomerCharge(
        @Path("id") id: String,
        @Body body: ReasonRequest,
    ): ApiEnvelope<CustomerChargeDto>
}
