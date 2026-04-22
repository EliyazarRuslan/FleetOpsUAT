package com.goldbell.fleetops.ui.form.network

import com.goldbell.fleetops.data.network.ApiEnvelope
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Retrofit interface for form-specific endpoints.
 *
 * Kept separate from the shared `ApiService` so the form agent can evolve its
 * own wire shape without forcing edits to the file the networking agent owns.
 * Both services share the same Retrofit singleton, so they see identical auth
 * + logging interceptors.
 */
interface FormApiService {

    /**
     * Vehicle auto-population endpoint — same pattern as the web accident
     * form. The caller is expected to debounce input before hitting this.
     */
    @GET("api/fleet/vehicle-lookup")
    suspend fun lookupVehicle(
        @Query("vehicleNumber") vehicleNumber: String,
    ): Response<ApiEnvelope<VehicleLookupDto>>

    /** Submit the completed 27-field breakdown report. */
    @POST("api/mobile/assignments/{id}/report")
    suspend fun submitReport(
        @Path("id") assignmentId: String,
        @Body request: MobileBreakdownReportRequest,
    ): Response<ApiEnvelope<MobileBreakdownReportResponse>>
}
