export type StudyStatus = "DESIGN" | "UAT" | "LIVE" | "LOCKED";

export interface Me {
  id: number;
  email: string;
  full_name: string;
  is_superuser: boolean;
  must_change_password: boolean;
  password_expires_at: string;
  last_login_at: string | null;
  studies: { id: number; code: string; title: string; status: StudyStatus; roles: string[]; site_ids: number[] }[];
  role_names: Record<string, string>;
  session_minutes: number;
}

export interface Study {
  id: number;
  code: string;
  number: string;
  title: string;
  protocol_number: string | null;
  phase: string;
  sponsor: string | null;
  therapeutic_area: string | null;
  indication: string | null;
  design: string;
  blinding: "OPEN" | "SINGLE" | "DOUBLE";
  target_enrollment: number;
  status: StudyStatus;
  version: number;
  description: string | null;
  enrolled: number;
  site_count: number;
  my_roles: string[];
  unblinded?: boolean;
  permissions?: string[];
  site_ids?: number[] | null;
  randomization_block_size: number;
}

export interface Site {
  id: number;
  site_number: string;
  name: string;
  principal_investigator: string | null;
  city: string | null;
  country: string | null;
  target_enrollment: number;
  status: string;
  enrolled: number;
}

export interface QueryCounts { open: number; answered: number; closed: number; system_open?: number; user_open?: number; system_answered?: number; user_answered?: number }

export interface SubjectSummary {
  id: number;
  screening_number: string;
  initials: string;
  status: string;
  gender: string | null;
  site_id: number;
  site: string;
  is_test: boolean;
  randomization_number: string | null;
  arm: string | null;
  kit_number: string | null;
  randomized_at: string | null;
  created_at: string;
  forms_total: number;
  forms_done: number;
  forms_locked: number;
  progress: number;
  queries: QueryCounts;
}

export type Stage = "DONE" | "PARTIAL" | "WAITING";
export interface VisitSummary {
  id: number;
  visit_def_id: number;
  code: string;
  name: string;
  occurrence: number;
  status: string;
  visit_date: string | null;
  not_done_reason: string | null;
  is_randomization_visit: boolean;
  progress: number;
  stages: { submitted: Stage; sdv: Stage; signed: Stage; frozen: Stage; locked: Stage };
  queries: QueryCounts;
  forms: { id: number; form_id: number; name: string; short_name: string; status: string; queries: QueryCounts }[];
}

export interface SubjectDetail extends SubjectSummary {
  visits: VisitSummary[];
  available_visits: { id: number; code: string; name: string; visit_type: string }[];
  deviations: number;
  comments: string | null;
}

export interface Option { code: string; label: string }

export interface FieldDef {
  id: number;
  form_id: number;
  sequence: number;
  column_name: string;
  label: string;
  item_type: string;
  size: number | null;
  decimals: number | null;
  code_list_id: number | null;
  code_list: string | null;
  options: Option[];
  mandatory: boolean;
  min_value: number | null;
  max_value: number | null;
  unit: string | null;
  help_text: string | null;
  sdv_required: boolean;
  derived_formula: string | null;
  visible_if: { field: string; equals: string } | null;
  autofill?: string | null;
  deviation_if?: string | null;
  checks?: number;
}

export interface EcrfField extends FieldDef {
  value: string | null;
  source: string | null;
  autofilled?: boolean;
  query_status: string | null;
  audit_count: number;
}

export interface QueryRow {
  id: number;
  subject_id: number;
  form_instance_id: number;
  field_id: number | null;
  field: string | null;
  field_label: string | null;
  origin: string;
  status: string;
  text: string;
  created_at: string;
  closed_at: string | null;
  messages: { id: number; action: string; text: string; created_at: string; author: string }[];
  screening_number?: string;
  visit?: string;
  form?: string;
  form_short?: string;
  age_days?: number;
  site_id?: number;
}

export interface FormInstanceDetail {
  id: number;
  status: string;
  ever_submitted: boolean;
  editable: boolean;
  form: { id: number; name: string; short_name: string; description: string | null };
  visit: { id: number; name: string; code: string; status: string; visit_date: string | null; is_randomization_visit: boolean };
  subject: { id: number; screening_number: string; initials: string; gender: string | null; status: string; randomization_number: string | null; kit_number: string | null };
  siblings: { id: number; short_name: string; name: string; status: string }[];
  fields: EcrfField[];
  context_values?: Record<string, string | null>;
  queries: QueryRow[];
  sdv_at: string | null;
  signed_at: string | null;
  frozen_at: string | null;
  locked_at: string | null;
  submitted_at: string | null;
  workflow?: { sdv: boolean; pi_sign: boolean; freeze: boolean };
}

export interface AuditRow {
  id: number;
  ts: string;
  user: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  subject_id: number | null;
  subject?: string | null;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
  ip: string | null;
  hash: string;
}

export interface FormDefRow {
  id: number;
  name: string;
  short_name: string;
  form_type: string;
  parent_form_id: number | null;
  parent_condition?: string | null;
  is_dropped?: boolean;
  description: string | null;
  is_repeating: boolean;
  design_status: string;
  version: number;
  sequence: number;
  field_count: number;
  visits?: string[];
  fields?: FieldDef[];
}

export interface CodeList { id: number; name: string; description: string | null; items: Option[] }
export interface VisitDef {
  id: number;
  code: string;
  name: string;
  sequence: number;
  day_offset: number;
  window_before: number;
  window_after: number;
  visit_type: string;
  is_randomization_visit: boolean;
  form_ids: number[];
}
