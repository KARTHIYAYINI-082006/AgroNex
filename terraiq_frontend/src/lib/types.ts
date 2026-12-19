export type Village = { id: number; name_en: string; name_hi: string; district: string; bigha_to_acre: string; lat: string; lng: string };
export type Service = {
  id: number; code: string; name_en: string; name_hi: string; unit: "hour" | "acre" | "day"; rate: string;
  machine_type: string | null; implement_type: string | null; acres_per_hour: string | null; deposit: string; late_fee_per_day: string; active: boolean;
};
export type Machine = {
  id: number; code: string; name: string; type: string; model: string | null; registration_no: string | null; status: string;
  engine_hours: string; service_interval_hours: string; last_service_engine_hours: string; last_service_date: string | null;
  purchase_cost: string | null; purchase_date: string | null; notes: string | null; service_state: "ok" | "due_soon" | "due"; hours_since_service: string;
};
export type Group = { id: number; name: string; village_id: number | null; leader_name: string | null; leader_phone: string | null; discount_pct: string; active: boolean };
export type Season = { id: number; code: string; name_en: string; name_hi: string; start_date: string; end_date: string };
export type Tool = { id: number; code: string; type: string; name: string; status: string; condition_note: string | null };
export type Field = { id: number; farmer_id: number; village_id: number; name: string; area_acres: string; original_value: string; original_unit: string; survey_no: string | null };
export type Farmer = {
  id: number; name: string; phone: string | null; email: string | null; village_id: number; group_id: number | null;
  preferred_language: "hi" | "en"; status_token: string; notes: string | null; fields: Field[]; created_at: string;
};
export type BookingRequest = {
  id: number; farmer_id: number | null; phone: string; caller_name: string | null; village_id: number | null; field_id: number | null;
  service_id: number | null; crop: string | null; preferred_date: string | null; time_window: string; source: string; status: string;
  received_at: string; queue_key: string; queue_override_reason: string | null; group_booking_id: number | null; audio_url: string | null;
  transcript: string | null; notes: string | null; close_reason: string | null; queue_position: number | null;
  farmer_name: string | null; field_acres: string | null;
};
export type Booking = {
  id: number; request_id: number | null; farmer_id: number; field_id: number; service_id: number; machine_id: number; implement_id: number | null;
  operator_id: number; crop: string | null; scheduled_start: string; scheduled_end: string; blocked_from: string; blocked_to: string;
  travel_minutes: number; travel_from_village_id: number | null; est_acres: string; rate: string; discount_pct: string; status: string;
  delay_reason: string | null; override_reason: string | null; farmer_name: string; farmer_phone: string | null; village_id: number;
  field_name: string; job_status: string | null;
};
export type Notification = {
  id: number; channel: string; recipient: string; template: string; language: string; subject: string | null; body: string;
  status: string; error: string | null; farmer_id: number | null; entity_type: string | null; entity_id: number | null; created_at: string;
};
