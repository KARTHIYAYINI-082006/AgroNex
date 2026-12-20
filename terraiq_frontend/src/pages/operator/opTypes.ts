export type OpJob = {
  booking_id: number; status: string; scheduled_start: string; scheduled_end: string; travel_minutes: number;
  farmer_name: string; farmer_phone: string | null; farmer_language: string; village_en: string; village_hi: string;
  field_name: string; field_acres: string; original_value: string; original_unit: string; service_code: string;
  service_en: string; service_hi: string; unit: "hour" | "acre"; rate: string; discount_pct: string; machine_id: number;
  machine_code: string; machine_engine_hours: string; implement_code: string | null; crop: string | null;
  job: null | {
    id: number; status: string; started_at: string; meter_start: string; ended_at: string | null; meter_end: string | null;
    acres_covered: string | null; stuck_minutes: number; stuck_reason: string | null; photo_url: string | null; notes: string | null;
    acre_mismatch: boolean; billable_qty: string | null; amount: string | null; otp_expires_at: string | null; otp_attempts: number;
    otp_sent_count: number; confirmed_at: string | null; confirmed_via: string | null;
  };
  /** What happened to the latest OTP SMS. */
  otp_delivery: null | "demo" | "queued" | "sent" | "failed";
  otp_error: string | null;
};
