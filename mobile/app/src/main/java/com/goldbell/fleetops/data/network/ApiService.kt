package com.goldbell.fleetops.data.network

import okhttp3.MultipartBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Multipart
import retrofit2.http.POST
import retrofit2.http.Part
import retrofit2.http.Path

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

    // TODO: wire up in assignments/form agents
    @Multipart
    @POST("api/mobile/photos")
    suspend fun uploadPhoto(
        @Part photo: MultipartBody.Part,
    ): Response<ApiEnvelope<String>>

    // TODO: wire up in push agent
    @POST("api/mobile/devices")
    suspend fun registerDevice(
        @Body request: DeviceRegisterRequest,
    ): Response<ApiEnvelope<Unit>>
}
