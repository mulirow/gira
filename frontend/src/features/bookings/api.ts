import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { client, type Json, type RequestBody } from "@/api/client";
import type { paths } from "@/api/schema";
import { useMe } from "@/features/auth/use-me";
import { idSchema } from "@/lib/schemas";
import { monthParam } from "./period";

export type Booking = Json<paths["/api/bookings"]["post"]["responses"][201]>;
export type MyBooking = Json<paths["/api/bookings/mine"]["get"]["responses"][200]>[number];
export type ReviewBooking = Json<paths["/api/bookings/review"]["get"]["responses"][200]>[number];
export type AvailabilityBooking = Json<paths["/api/resources/{resourceId}/bookings"]["get"]["responses"][200]>[number];

export function useAvailability(resourceId: string, year: number, monthIndex: number, enabled = true) {
  const month = monthParam(year, monthIndex);
  return useQuery({
    queryKey: ["bookings", "availability", resourceId, month],
    enabled: enabled && month !== null,
    // The Query signal cancels the previous request when the month or the room changes.
    queryFn: async ({ signal }) => {
      const { data } = await client.GET("/api/resources/{resourceId}/bookings", {
        params: { path: { resourceId: idSchema.parse(resourceId) }, query: { month: month ?? "" } },
        signal,
      });
      return data as AvailabilityBooking[];
    },
  });
}

export function useMyBookings() {
  return useQuery({
    queryKey: ["bookings", "mine"],
    queryFn: async () => {
      const { data } = await client.GET("/api/bookings/mine");
      return data as MyBooking[];
    },
  });
}

// Requester name and e-mail live only in this query, and only managers run it.
export function useReviewBookings() {
  const me = useMe();
  const queryClient = useQueryClient();
  const isManager = (me.data?.managedCoordinationIds.length ?? 0) > 0;

  // Losing the role (revoked link) drops the cached requester data.
  useEffect(() => {
    if (me.data && !isManager) queryClient.removeQueries({ queryKey: ["bookings", "review"] });
  }, [me.data, isManager, queryClient]);

  return useQuery({
    queryKey: ["bookings", "review"],
    enabled: isManager,
    queryFn: async () => {
      const { data } = await client.GET("/api/bookings/review");
      return data as ReviewBooking[];
    },
  });
}

function useBookingMutation<TVariables, TResult = unknown>(mutationFn: (variables: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bookings"] }),
  });
}

export type BookingRequestBody = RequestBody<paths["/api/bookings"]["post"]>;

export function useRequestBooking() {
  return useBookingMutation(async ({ resourceId, days }: BookingRequestBody) => {
    // Only these fields: the backend decides who the requester is and the initial status.
    const body = { resourceId: idSchema.parse(resourceId), days: days.map(({ startsAt, endsAt }) => ({ startsAt, endsAt })) };
    await client.POST("/api/bookings", { body });
  });
}

export function useCancelBooking(bookingId: string) {
  return useBookingMutation(async () => {
    await client.POST("/api/bookings/{bookingId}/cancel", { params: { path: { bookingId: idSchema.parse(bookingId) } } });
  });
}

export function useApproveBooking(bookingId: string) {
  return useBookingMutation(async () => {
    await client.POST("/api/bookings/{bookingId}/approve", { params: { path: { bookingId: idSchema.parse(bookingId) } } });
  });
}

export function useRejectBooking(bookingId: string) {
  return useBookingMutation(async (reason: string) => {
    await client.POST("/api/bookings/{bookingId}/reject", {
      params: { path: { bookingId: idSchema.parse(bookingId) } },
      body: { reason },
    });
  });
}

export function useManagerCancelBooking(bookingId: string) {
  return useBookingMutation(async () => {
    await client.POST("/api/bookings/{bookingId}/manager-cancel", {
      params: { path: { bookingId: idSchema.parse(bookingId) } },
    });
  });
}
