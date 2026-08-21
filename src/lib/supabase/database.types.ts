/**
 * Database types for the Tutory Supabase schema.
 *
 * Generated from supabase/migrations by scripts/gen-db-types.py — regenerate
 * with `npm run db:types` after changing a migration; do not edit by hand.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      booking_requests: {
        Row: {
          id: string;
          student_id: string;
          teacher_id: string;
          duration_minutes: number;
          weeks: number;
          start_date: string;
          slots: Json;
          total_minutes: number;
          status: Database["public"]["Enums"]["booking_request_status"];
          student_note: string | null;
          teacher_note: string | null;
          counter_of: string | null;
          proposed_by: string;
          expires_at: string;
          responded_at: string | null;
          created_at: string;
          credit_held: boolean;
        };
        Insert: {
          id?: string;
          student_id: string;
          teacher_id: string;
          duration_minutes: number;
          weeks: number;
          start_date: string;
          slots: Json;
          total_minutes: number;
          status?: Database["public"]["Enums"]["booking_request_status"];
          student_note?: string | null;
          teacher_note?: string | null;
          counter_of?: string | null;
          proposed_by: string;
          expires_at: string;
          responded_at?: string | null;
          created_at?: string;
          credit_held?: boolean;
        };
        Update: {
          id?: string;
          student_id?: string;
          teacher_id?: string;
          duration_minutes?: number;
          weeks?: number;
          start_date?: string;
          slots?: Json;
          total_minutes?: number;
          status?: Database["public"]["Enums"]["booking_request_status"];
          student_note?: string | null;
          teacher_note?: string | null;
          counter_of?: string | null;
          proposed_by?: string;
          expires_at?: string;
          responded_at?: string | null;
          created_at?: string;
          credit_held?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "booking_requests_counter_of_fkey";
            columns: ["counter_of"];
            isOneToOne: false;
            referencedRelation: "booking_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_requests_proposed_by_fkey";
            columns: ["proposed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_requests_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_requests_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teacher_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      credit_ledger: {
        Row: {
          id: number;
          student_id: string;
          reason: Database["public"]["Enums"]["ledger_reason"];
          delta_minutes: number;
          delta_reserved_minutes: number;
          balance_after: number;
          reserved_after: number;
          booking_request_id: string | null;
          lesson_id: string | null;
          payment_order_id: string | null;
          memo: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          student_id: string;
          reason: Database["public"]["Enums"]["ledger_reason"];
          delta_minutes: number;
          delta_reserved_minutes?: number;
          balance_after: number;
          reserved_after: number;
          booking_request_id?: string | null;
          lesson_id?: string | null;
          payment_order_id?: string | null;
          memo?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          student_id?: string;
          reason?: Database["public"]["Enums"]["ledger_reason"];
          delta_minutes?: number;
          delta_reserved_minutes?: number;
          balance_after?: number;
          reserved_after?: number;
          booking_request_id?: string | null;
          lesson_id?: string | null;
          payment_order_id?: string | null;
          memo?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "credit_ledger_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      lesson_feedback: {
        Row: {
          id: string;
          lesson_id: string;
          teacher_id: string;
          kind: Database["public"]["Enums"]["feedback_kind"];
          body: string;
          offset_seconds: number | null;
          quoted_text: string | null;
          corrected_text: string | null;
          pronunciation: number | null;
          fluency: number | null;
          grammar: number | null;
          vocabulary: number | null;
          homework: string | null;
          new_vocabulary: string[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          lesson_id: string;
          teacher_id: string;
          kind?: Database["public"]["Enums"]["feedback_kind"];
          body: string;
          offset_seconds?: number | null;
          quoted_text?: string | null;
          corrected_text?: string | null;
          pronunciation?: number | null;
          fluency?: number | null;
          grammar?: number | null;
          vocabulary?: number | null;
          homework?: string | null;
          new_vocabulary?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          lesson_id?: string;
          teacher_id?: string;
          kind?: Database["public"]["Enums"]["feedback_kind"];
          body?: string;
          offset_seconds?: number | null;
          quoted_text?: string | null;
          corrected_text?: string | null;
          pronunciation?: number | null;
          fluency?: number | null;
          grammar?: number | null;
          vocabulary?: number | null;
          homework?: string | null;
          new_vocabulary?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lesson_feedback_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: true;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_feedback_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teacher_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      lesson_messages: {
        Row: {
          id: string;
          lesson_id: string;
          sender_id: string | null;
          kind: Database["public"]["Enums"]["message_kind"];
          body: string | null;
          attachment_path: string | null;
          attachment_name: string | null;
          attachment_mime: string | null;
          attachment_size: number | null;
          attachment_width: number | null;
          attachment_height: number | null;
          duration_seconds: number | null;
          reply_to: string | null;
          edited_at: string | null;
          deleted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          lesson_id: string;
          sender_id?: string | null;
          kind?: Database["public"]["Enums"]["message_kind"];
          body?: string | null;
          attachment_path?: string | null;
          attachment_name?: string | null;
          attachment_mime?: string | null;
          attachment_size?: number | null;
          attachment_width?: number | null;
          attachment_height?: number | null;
          duration_seconds?: number | null;
          reply_to?: string | null;
          edited_at?: string | null;
          deleted_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          lesson_id?: string;
          sender_id?: string | null;
          kind?: Database["public"]["Enums"]["message_kind"];
          body?: string | null;
          attachment_path?: string | null;
          attachment_name?: string | null;
          attachment_mime?: string | null;
          attachment_size?: number | null;
          attachment_width?: number | null;
          attachment_height?: number | null;
          duration_seconds?: number | null;
          reply_to?: string | null;
          edited_at?: string | null;
          deleted_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lesson_messages_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_messages_reply_to_fkey";
            columns: ["reply_to"];
            isOneToOne: false;
            referencedRelation: "lesson_messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_messages_sender_id_fkey";
            columns: ["sender_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      lesson_reviews: {
        Row: {
          lesson_id: string;
          student_id: string;
          teacher_id: string;
          rating: number;
          comment: string | null;
          created_at: string;
        };
        Insert: {
          lesson_id: string;
          student_id: string;
          teacher_id: string;
          rating: number;
          comment?: string | null;
          created_at?: string;
        };
        Update: {
          lesson_id?: string;
          student_id?: string;
          teacher_id?: string;
          rating?: number;
          comment?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lesson_reviews_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: true;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_reviews_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_reviews_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teacher_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      lessons: {
        Row: {
          id: string;
          booking_request_id: string | null;
          student_id: string;
          teacher_id: string;
          starts_at: string;
          duration_minutes: number;
          ends_at: string;
          status: Database["public"]["Enums"]["lesson_status"];
          started_at: string | null;
          ended_at: string | null;
          actual_minutes: number | null;
          refunded_minutes: number;
          topic: string | null;
          cancel_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          booking_request_id?: string | null;
          student_id: string;
          teacher_id: string;
          starts_at: string;
          duration_minutes: number;
          ends_at?: string;
          status?: Database["public"]["Enums"]["lesson_status"];
          started_at?: string | null;
          ended_at?: string | null;
          actual_minutes?: number | null;
          refunded_minutes?: number;
          topic?: string | null;
          cancel_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          booking_request_id?: string | null;
          student_id?: string;
          teacher_id?: string;
          starts_at?: string;
          duration_minutes?: number;
          ends_at?: string;
          status?: Database["public"]["Enums"]["lesson_status"];
          started_at?: string | null;
          ended_at?: string | null;
          actual_minutes?: number | null;
          refunded_minutes?: number;
          topic?: string | null;
          cancel_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lessons_booking_request_id_fkey";
            columns: ["booking_request_id"];
            isOneToOne: false;
            referencedRelation: "booking_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lessons_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lessons_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teacher_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      message_reactions: {
        Row: {
          message_id: string;
          user_id: string;
          emoji: string;
          created_at: string;
        };
        Insert: {
          message_id: string;
          user_id: string;
          emoji: string;
          created_at?: string;
        };
        Update: {
          message_id?: string;
          user_id?: string;
          emoji?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "lesson_messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "message_reactions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      message_receipts: {
        Row: {
          message_id: string;
          user_id: string;
          read_at: string;
        };
        Insert: {
          message_id: string;
          user_id: string;
          read_at?: string;
        };
        Update: {
          message_id?: string;
          user_id?: string;
          read_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "message_receipts_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "lesson_messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "message_receipts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          kind: string;
          title: string;
          body: string | null;
          link: string | null;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          kind: string;
          title: string;
          body?: string | null;
          link?: string | null;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          kind?: string;
          title?: string;
          body?: string | null;
          link?: string | null;
          read_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_orders: {
        Row: {
          id: string;
          student_id: string;
          hours: number;
          minutes: number;
          amount_krw: number;
          method: Database["public"]["Enums"]["payment_method"];
          status: Database["public"]["Enums"]["payment_status"];
          provider: string;
          provider_order_id: string | null;
          provider_payment_key: string | null;
          receipt_url: string | null;
          failure_reason: string | null;
          idempotency_key: string;
          raw_payload: Json | null;
          created_at: string;
          paid_at: string | null;
          canceled_at: string | null;
        };
        Insert: {
          id?: string;
          student_id: string;
          hours: number;
          minutes: number;
          amount_krw: number;
          method: Database["public"]["Enums"]["payment_method"];
          status?: Database["public"]["Enums"]["payment_status"];
          provider?: string;
          provider_order_id?: string | null;
          provider_payment_key?: string | null;
          receipt_url?: string | null;
          failure_reason?: string | null;
          idempotency_key: string;
          raw_payload?: Json | null;
          created_at?: string;
          paid_at?: string | null;
          canceled_at?: string | null;
        };
        Update: {
          id?: string;
          student_id?: string;
          hours?: number;
          minutes?: number;
          amount_krw?: number;
          method?: Database["public"]["Enums"]["payment_method"];
          status?: Database["public"]["Enums"]["payment_status"];
          provider?: string;
          provider_order_id?: string | null;
          provider_payment_key?: string | null;
          receipt_url?: string | null;
          failure_reason?: string | null;
          idempotency_key?: string;
          raw_payload?: Json | null;
          created_at?: string;
          paid_at?: string | null;
          canceled_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payment_orders_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payout_lessons: {
        Row: {
          payout_id: string;
          lesson_id: string;
          billable_minutes: number;
        };
        Insert: {
          payout_id: string;
          lesson_id: string;
          billable_minutes: number;
        };
        Update: {
          payout_id?: string;
          lesson_id?: string;
          billable_minutes?: number;
        };
        Relationships: [
          {
            foreignKeyName: "payout_lessons_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: true;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payout_lessons_payout_id_fkey";
            columns: ["payout_id"];
            isOneToOne: false;
            referencedRelation: "payouts";
            referencedColumns: ["id"];
          },
        ];
      };
      payouts: {
        Row: {
          id: string;
          teacher_id: string;
          period_start: string;
          period_end: string;
          lesson_count: number;
          student_count: number;
          billable_minutes: number;
          payout_krw_per_hour: number;
          gross_revenue_krw: number;
          amount_krw: number;
          platform_margin_krw: number;
          status: Database["public"]["Enums"]["payout_status"];
          memo: string | null;
          created_by: string | null;
          created_at: string;
          approved_at: string | null;
          paid_at: string | null;
        };
        Insert: {
          id?: string;
          teacher_id: string;
          period_start: string;
          period_end: string;
          lesson_count?: number;
          student_count?: number;
          billable_minutes?: number;
          payout_krw_per_hour: number;
          gross_revenue_krw?: number;
          amount_krw?: number;
          platform_margin_krw?: number;
          status?: Database["public"]["Enums"]["payout_status"];
          memo?: string | null;
          created_by?: string | null;
          created_at?: string;
          approved_at?: string | null;
          paid_at?: string | null;
        };
        Update: {
          id?: string;
          teacher_id?: string;
          period_start?: string;
          period_end?: string;
          lesson_count?: number;
          student_count?: number;
          billable_minutes?: number;
          payout_krw_per_hour?: number;
          gross_revenue_krw?: number;
          amount_krw?: number;
          platform_margin_krw?: number;
          status?: Database["public"]["Enums"]["payout_status"];
          memo?: string | null;
          created_by?: string | null;
          created_at?: string;
          approved_at?: string | null;
          paid_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payouts_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payouts_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teacher_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          id: string;
          role: Database["public"]["Enums"]["user_role"];
          full_name: string;
          avatar_url: string | null;
          timezone: string;
          country: string | null;
          bio: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          role?: Database["public"]["Enums"]["user_role"];
          full_name?: string;
          avatar_url?: string | null;
          timezone?: string;
          country?: string | null;
          bio?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          role?: Database["public"]["Enums"]["user_role"];
          full_name?: string;
          avatar_url?: string | null;
          timezone?: string;
          country?: string | null;
          bio?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_id_fkey";
            columns: ["id"];
            isOneToOne: true;
            referencedRelation: "auth.users";
            referencedColumns: ["id"];
          },
        ];
      };
      student_teachers: {
        Row: {
          student_id: string;
          teacher_id: string;
          created_at: string;
        };
        Insert: {
          student_id: string;
          teacher_id: string;
          created_at?: string;
        };
        Update: {
          student_id?: string;
          teacher_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_teachers_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "student_teachers_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teacher_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      teacher_availability: {
        Row: {
          id: string;
          teacher_id: string;
          weekday: number;
          start_minute: number;
          end_minute: number;
        };
        Insert: {
          id?: string;
          teacher_id: string;
          weekday: number;
          start_minute: number;
          end_minute: number;
        };
        Update: {
          id?: string;
          teacher_id?: string;
          weekday?: number;
          start_minute?: number;
          end_minute?: number;
        };
        Relationships: [
          {
            foreignKeyName: "teacher_availability_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teacher_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      teacher_profiles: {
        Row: {
          id: string;
          headline: string;
          intro: string;
          intro_video_url: string | null;
          specialties: string[];
          teaches_languages: string[];
          speaks_languages: string[];
          native_language: string;
          years_experience: number;
          payout_krw_per_hour: number;
          is_published: boolean;
          rating_avg: number;
          rating_count: number;
          lessons_taught: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          headline?: string;
          intro?: string;
          intro_video_url?: string | null;
          specialties?: string[];
          teaches_languages?: string[];
          speaks_languages?: string[];
          native_language?: string;
          years_experience?: number;
          payout_krw_per_hour?: number;
          is_published?: boolean;
          rating_avg?: number;
          rating_count?: number;
          lessons_taught?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          headline?: string;
          intro?: string;
          intro_video_url?: string | null;
          specialties?: string[];
          teaches_languages?: string[];
          speaks_languages?: string[];
          native_language?: string;
          years_experience?: number;
          payout_krw_per_hour?: number;
          is_published?: boolean;
          rating_avg?: number;
          rating_count?: number;
          lessons_taught?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "teacher_profiles_id_fkey";
            columns: ["id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      wallets: {
        Row: {
          student_id: string;
          balance_minutes: number;
          reserved_minutes: number;
          updated_at: string;
        };
        Insert: {
          student_id: string;
          balance_minutes?: number;
          reserved_minutes?: number;
          updated_at?: string;
        };
        Update: {
          student_id?: string;
          balance_minutes?: number;
          reserved_minutes?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "wallets_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      webrtc_signals: {
        Row: {
          id: number;
          lesson_id: string;
          sender_id: string;
          recipient_id: string;
          kind: string;
          payload: Json;
          created_at: string;
        };
        Insert: {
          id?: number;
          lesson_id: string;
          sender_id: string;
          recipient_id: string;
          kind: string;
          payload: Json;
          created_at?: string;
        };
        Update: {
          id?: number;
          lesson_id?: string;
          sender_id?: string;
          recipient_id?: string;
          kind?: string;
          payload?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "webrtc_signals_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "webrtc_signals_recipient_id_fkey";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "webrtc_signals_sender_id_fkey";
            columns: ["sender_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      adjust_student_credit: { Args: { p_student: string; p_delta_minutes: number; p_memo: string }; Returns: Database["public"]["Tables"]["wallets"]["Row"] };
      app_role: { Args: { p_user?: string }; Returns: Database["public"]["Enums"]["user_role"] };
      can_access_lesson: { Args: { p_lesson: string; p_user?: string }; Returns: boolean };
      cancel_lesson: { Args: { p_lesson_id: string; p_reason?: string }; Returns: Database["public"]["Tables"]["lessons"]["Row"] };
      confirm_topup_order: { Args: { p_order_id: string; p_provider_payment_key?: string; p_receipt_url?: string; p_raw?: Json }; Returns: Database["public"]["Tables"]["payment_orders"]["Row"] };
      counter_booking_request: { Args: { p_request_id: string; p_duration_minutes: number; p_weeks: number; p_start_date: string; p_slots: Json; p_note?: string }; Returns: Database["public"]["Tables"]["booking_requests"]["Row"] };
      create_topup_order: { Args: { p_hours: number; p_method: Database["public"]["Enums"]["payment_method"]; p_idempotency_key: string; p_provider?: string }; Returns: Database["public"]["Tables"]["payment_orders"]["Row"] };
      end_lesson: { Args: { p_lesson_id: string }; Returns: Database["public"]["Tables"]["lessons"]["Row"] };
      expand_weekly_plan: { Args: { p_start_date: string; p_slots: Json; p_weeks: number }; Returns: { starts_at: string }[] };
      expire_booking_requests: { Args: Record<string, never>; Returns: number };
      fail_topup_order: { Args: { p_order_id: string; p_reason: string }; Returns: Database["public"]["Tables"]["payment_orders"]["Row"] };
      generate_payouts: { Args: { p_period_start: string; p_period_end: string }; Returns: Database["public"]["Tables"]["payouts"]["Row"][] };
      is_client_write: { Args: Record<string, never>; Returns: boolean };
      is_master: { Args: { p_user?: string }; Returns: boolean };
      is_teacher: { Args: { p_user?: string }; Returns: boolean };
      lesson_room_open: { Args: { p_lesson: unknown; p_now?: unknown }; Returns: boolean };
      mark_no_show: { Args: { p_lesson_id: string }; Returns: Database["public"]["Tables"]["lessons"]["Row"] };
      purge_stale_signals: { Args: Record<string, never>; Returns: number };
      respond_to_booking_request: { Args: { p_request_id: string; p_accept: boolean; p_note?: string }; Returns: Database["public"]["Tables"]["booking_requests"]["Row"] };
      respond_to_counter_offer: { Args: { p_request_id: string; p_accept: boolean; p_note?: string }; Returns: Database["public"]["Tables"]["booking_requests"]["Row"] };
      set_payout_status: { Args: { p_payout_id: string; p_status: Database["public"]["Enums"]["payout_status"] }; Returns: Database["public"]["Tables"]["payouts"]["Row"] };
      start_lesson: { Args: { p_lesson_id: string }; Returns: Database["public"]["Tables"]["lessons"]["Row"] };
      submit_booking_request: { Args: { p_teacher_id: string; p_duration_minutes: number; p_weeks: number; p_start_date: string; p_slots: Json; p_note?: string }; Returns: Database["public"]["Tables"]["booking_requests"]["Row"] };
      validate_plan_slots: { Args: { p_slots: Json; p_duration: number }; Returns: undefined };
      withdraw_booking_request: { Args: { p_request_id: string }; Returns: Database["public"]["Tables"]["booking_requests"]["Row"] };
    };
    Enums: {
      booking_request_status: "pending" | "countered" | "accepted" | "declined" | "withdrawn" | "expired";
      feedback_kind: "live" | "summary";
      ledger_reason: "topup" | "booking_hold" | "hold_release" | "lesson_charge" | "cancel_refund" | "admin_adjustment";
      lesson_status: "scheduled" | "live" | "completed" | "canceled_by_student" | "canceled_by_teacher" | "no_show";
      message_kind: "text" | "image" | "video" | "audio" | "file" | "system";
      payment_method: "card" | "bank_transfer" | "naverpay" | "kakaopay" | "tosspay" | "mock";
      payment_status: "pending" | "paid" | "failed" | "canceled" | "refunded";
      payout_status: "draft" | "approved" | "paid";
      user_role: "student" | "teacher" | "master";
    };
    CompositeTypes: { [_ in never]: never };
  };
}

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
export type Inserts<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];
export type Enums<T extends keyof Database["public"]["Enums"]> =
  Database["public"]["Enums"][T];

