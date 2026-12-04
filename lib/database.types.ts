// GENERATED from the Supabase prod schema (project ref `zucuzhtiitibsvryenpi`) — do not edit.
//
// Regenerate with the Supabase MCP server configured in `.mcp.json` at the repo root:
//   mcp__supabase__generate_typescript_types   (no arguments; it reads the project ref from .mcp.json)
// then write the returned `types` string over this file, keeping this header.
//
// CLI equivalent, if the MCP server is unavailable:
//   npx supabase gen types typescript --project-id zucuzhtiitibsvryenpi > lib/database.types.ts
//
// Why this file exists: without a `Database` generic, supabase-js infers an embedded
// relation's cardinality from the select string alone, and a select string carries no
// cardinality — so `product:products(name)` was always inferred as an array while
// PostgREST returns a single object for a many-to-one embed. The `Relationships`
// metadata below is what lets supabase-js get that right. See CLAUDE.md.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      archive_chromebb_pricing_before_20261202: {
        Row: {
          confidence: number | null
          ev_high: number | null
          ev_low: number | null
          ev_mid: number | null
          fetched_at: string | null
          player: string | null
          player_product_id: string | null
          snapshotted_at: string | null
          team: string | null
          variants_priced: number | null
          variants_total: number | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          ev_high?: number | null
          ev_low?: number | null
          ev_mid?: number | null
          fetched_at?: string | null
          player?: string | null
          player_product_id?: string | null
          snapshotted_at?: string | null
          team?: string | null
          variants_priced?: number | null
          variants_total?: number | null
        }
        Update: {
          confidence?: number | null
          ev_high?: number | null
          ev_low?: number | null
          ev_mid?: number | null
          fetched_at?: string | null
          player?: string | null
          player_product_id?: string | null
          snapshotted_at?: string | null
          team?: string | null
          variants_priced?: number | null
          variants_total?: number | null
        }
        Relationships: []
      }
      archive_merged_players_20261129: {
        Row: {
          created_at: string | null
          id: string | null
          is_high_volatility: boolean | null
          is_icon: boolean | null
          is_rookie: boolean | null
          name: string | null
          prospect_rank: number | null
          prospect_rank_source: string | null
          prospect_rank_updated_at: string | null
          prospect_status: string | null
          sport_id: string | null
          team: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string | null
          is_high_volatility?: boolean | null
          is_icon?: boolean | null
          is_rookie?: boolean | null
          name?: string | null
          prospect_rank?: number | null
          prospect_rank_source?: string | null
          prospect_rank_updated_at?: string | null
          prospect_status?: string | null
          sport_id?: string | null
          team?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string | null
          is_high_volatility?: boolean | null
          is_icon?: boolean | null
          is_rookie?: boolean | null
          name?: string | null
          prospect_rank?: number | null
          prospect_rank_source?: string | null
          prospect_rank_updated_at?: string | null
          prospect_status?: string | null
          sport_id?: string | null
          team?: string | null
        }
        Relationships: []
      }
      archive_merged_pps_20261129: {
        Row: {
          bd_only_sets: number | null
          breakerz_note: string | null
          breakerz_score: number | null
          buzz_score: number | null
          c_score: number | null
          cardhedger_card_id: string | null
          checklist_card_numbers: string[] | null
          created_at: string | null
          ev_override: number | null
          ev_override_note: string | null
          ev_override_set_at: string | null
          ev_override_set_by: string | null
          hobby_sets: number | null
          id: string | null
          insert_only: boolean | null
          player_id: string | null
          pre_release_base_ev: number | null
          product_id: string | null
          total_sets: number | null
        }
        ComputedFields: never
        Insert: {
          bd_only_sets?: number | null
          breakerz_note?: string | null
          breakerz_score?: number | null
          buzz_score?: number | null
          c_score?: number | null
          cardhedger_card_id?: string | null
          checklist_card_numbers?: string[] | null
          created_at?: string | null
          ev_override?: number | null
          ev_override_note?: string | null
          ev_override_set_at?: string | null
          ev_override_set_by?: string | null
          hobby_sets?: number | null
          id?: string | null
          insert_only?: boolean | null
          player_id?: string | null
          pre_release_base_ev?: number | null
          product_id?: string | null
          total_sets?: number | null
        }
        Update: {
          bd_only_sets?: number | null
          breakerz_note?: string | null
          breakerz_score?: number | null
          buzz_score?: number | null
          c_score?: number | null
          cardhedger_card_id?: string | null
          checklist_card_numbers?: string[] | null
          created_at?: string | null
          ev_override?: number | null
          ev_override_note?: string | null
          ev_override_set_at?: string | null
          ev_override_set_by?: string | null
          hobby_sets?: number | null
          id?: string | null
          insert_only?: boolean | null
          player_id?: string | null
          pre_release_base_ev?: number | null
          product_id?: string | null
          total_sets?: number | null
        }
        Relationships: []
      }
      archive_merged_variants_20261129: {
        Row: {
          bd_only_sets: number | null
          breaker_odds: string | null
          card_number: string | null
          cardhedger_card_id: string | null
          created_at: string | null
          hobby_odds: string | null
          hobby_sets: number | null
          id: string | null
          is_sp: boolean | null
          jumbo_odds: number | null
          jumbo_sets: number | null
          match_confidence: number | null
          match_tier: string | null
          player_product_id: string | null
          print_run: number | null
          variant_name: string | null
        }
        ComputedFields: never
        Insert: {
          bd_only_sets?: number | null
          breaker_odds?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          created_at?: string | null
          hobby_odds?: string | null
          hobby_sets?: number | null
          id?: string | null
          is_sp?: boolean | null
          jumbo_odds?: number | null
          jumbo_sets?: number | null
          match_confidence?: number | null
          match_tier?: string | null
          player_product_id?: string | null
          print_run?: number | null
          variant_name?: string | null
        }
        Update: {
          bd_only_sets?: number | null
          breaker_odds?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          created_at?: string | null
          hobby_odds?: string | null
          hobby_sets?: number | null
          id?: string | null
          is_sp?: boolean | null
          jumbo_odds?: number | null
          jumbo_sets?: number | null
          match_confidence?: number | null
          match_tier?: string | null
          player_product_id?: string | null
          print_run?: number | null
          variant_name?: string | null
        }
        Relationships: []
      }
      archive_print_run_20261202: {
        Row: {
          archived_at: string | null
          card_number: string | null
          cardhedger_card_id: string | null
          id: string | null
          new_print_run: number | null
          old_print_run: number | null
          player_product_id: string | null
          variant_name: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          id?: string | null
          new_print_run?: number | null
          old_print_run?: number | null
          player_product_id?: string | null
          variant_name?: string | null
        }
        Update: {
          archived_at?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          id?: string | null
          new_print_run?: number | null
          old_print_run?: number | null
          player_product_id?: string | null
          variant_name?: string | null
        }
        Relationships: []
      }
      archive_sapphire_variants_20261202: {
        Row: {
          archived_at: string | null
          bd_only_sets: number | null
          breaker_odds: string | null
          card_number: string | null
          cardhedger_card_id: string | null
          created_at: string | null
          hobby_odds: string | null
          hobby_sets: number | null
          id: string | null
          is_sp: boolean | null
          jumbo_odds: number | null
          jumbo_sets: number | null
          match_confidence: number | null
          match_tier: string | null
          player_id: string | null
          player_product_id: string | null
          print_run: number | null
          product_id: string | null
          variant_name: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          bd_only_sets?: number | null
          breaker_odds?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          created_at?: string | null
          hobby_odds?: string | null
          hobby_sets?: number | null
          id?: string | null
          is_sp?: boolean | null
          jumbo_odds?: number | null
          jumbo_sets?: number | null
          match_confidence?: number | null
          match_tier?: string | null
          player_id?: string | null
          player_product_id?: string | null
          print_run?: number | null
          product_id?: string | null
          variant_name?: string | null
        }
        Update: {
          archived_at?: string | null
          bd_only_sets?: number | null
          breaker_odds?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          created_at?: string | null
          hobby_odds?: string | null
          hobby_sets?: number | null
          id?: string | null
          is_sp?: boolean | null
          jumbo_odds?: number | null
          jumbo_sets?: number | null
          match_confidence?: number | null
          match_tier?: string | null
          player_id?: string | null
          player_product_id?: string | null
          print_run?: number | null
          product_id?: string | null
          variant_name?: string | null
        }
        Relationships: []
      }
      archive_variant_dupes_20261130: {
        Row: {
          archived_at: string
          bd_only_sets: number
          breaker_odds: string | null
          card_number: string | null
          cardhedger_card_id: string | null
          created_at: string
          dup_rank: number | null
          hobby_odds: string | null
          hobby_sets: number
          id: string
          is_sp: boolean
          jumbo_odds: number | null
          jumbo_sets: number
          kept_id: string | null
          match_confidence: number | null
          match_tier: string | null
          player_product_id: string
          print_run: number | null
          variant_name: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string
          bd_only_sets?: number
          breaker_odds?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          created_at?: string
          dup_rank?: number | null
          hobby_odds?: string | null
          hobby_sets?: number
          id?: string
          is_sp?: boolean
          jumbo_odds?: number | null
          jumbo_sets?: number
          kept_id?: string | null
          match_confidence?: number | null
          match_tier?: string | null
          player_product_id: string
          print_run?: number | null
          variant_name: string
        }
        Update: {
          archived_at?: string
          bd_only_sets?: number
          breaker_odds?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          created_at?: string
          dup_rank?: number | null
          hobby_odds?: string | null
          hobby_sets?: number
          id?: string
          is_sp?: boolean
          jumbo_odds?: number | null
          jumbo_sets?: number
          kept_id?: string | null
          match_confidence?: number | null
          match_tier?: string | null
          player_product_id?: string
          print_run?: number | null
          variant_name?: string
        }
        Relationships: []
      }
      archive_wrong_player_bindings_20261202: {
        Row: {
          archived_at: string | null
          card_number: string | null
          ch_player: string | null
          id: string | null
          old_cardhedger_card_id: string | null
          old_match_confidence: number | null
          old_match_tier: string | null
          our_player: string | null
          player_product_id: string | null
          variant_name: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          card_number?: string | null
          ch_player?: string | null
          id?: string | null
          old_cardhedger_card_id?: string | null
          old_match_confidence?: number | null
          old_match_tier?: string | null
          our_player?: string | null
          player_product_id?: string | null
          variant_name?: string | null
        }
        Update: {
          archived_at?: string | null
          card_number?: string | null
          ch_player?: string | null
          id?: string | null
          old_cardhedger_card_id?: string | null
          old_match_confidence?: number | null
          old_match_tier?: string | null
          our_player?: string | null
          player_product_id?: string | null
          variant_name?: string | null
        }
        Relationships: []
      }
      break_feed_gap_notices: {
        Row: {
          ask_dollars: number | null
          became_actionable_at: string
          break_count: number | null
          ch_set_name: string | null
          checklist_cards: number | null
          notified_at: string | null
          phrase: string
          sport: string | null
        }
        ComputedFields: never
        Insert: {
          ask_dollars?: number | null
          became_actionable_at?: string
          break_count?: number | null
          ch_set_name?: string | null
          checklist_cards?: number | null
          notified_at?: string | null
          phrase: string
          sport?: string | null
        }
        Update: {
          ask_dollars?: number | null
          became_actionable_at?: string
          break_count?: number | null
          ch_set_name?: string | null
          checklist_cards?: number | null
          notified_at?: string | null
          phrase?: string
          sport?: string | null
        }
        Relationships: []
      }
      break_feed_gap_probes: {
        Row: {
          ch_candidate_count: number
          ch_card_count: number | null
          ch_set_name: string | null
          checklist_available: boolean
          checklist_cards: number | null
          checklist_url: string | null
          error: string | null
          phrase: string
          phrase_key: string
          probed_at: string
          sport: string | null
        }
        ComputedFields: never
        Insert: {
          ch_candidate_count?: number
          ch_card_count?: number | null
          ch_set_name?: string | null
          checklist_available?: boolean
          checklist_cards?: number | null
          checklist_url?: string | null
          error?: string | null
          phrase: string
          phrase_key: string
          probed_at?: string
          sport?: string | null
        }
        Update: {
          ch_candidate_count?: number
          ch_card_count?: number | null
          ch_set_name?: string | null
          checklist_available?: boolean
          checklist_cards?: number | null
          checklist_url?: string | null
          error?: string | null
          phrase?: string
          phrase_key?: string
          probed_at?: string
          sport?: string | null
        }
        Relationships: []
      }
      break_feed_sources: {
        Row: {
          base_url: string | null
          collection_handle: string | null
          created_at: string
          id: string
          identifier: string
          is_active: boolean
          kind: string
          label: string | null
          last_error: string | null
          last_scraped_at: string | null
        }
        ComputedFields: never
        Insert: {
          base_url?: string | null
          collection_handle?: string | null
          created_at?: string
          id?: string
          identifier: string
          is_active?: boolean
          kind: string
          label?: string | null
          last_error?: string | null
          last_scraped_at?: string | null
        }
        Update: {
          base_url?: string | null
          collection_handle?: string | null
          created_at?: string
          id?: string
          identifier?: string
          is_active?: boolean
          kind?: string
          label?: string | null
          last_error?: string | null
          last_scraped_at?: string | null
        }
        Relationships: []
      }
      breaker_slot_asks: {
        Row: {
          ask_price: number
          break_ref: string
          break_title: string
          break_url: string | null
          configuration: string | null
          id: string
          is_available: boolean | null
          matched_product_id: string | null
          observation_id: string | null
          observed_at: string
          resolved_player_id: string | null
          resolved_team: string | null
          shop: string
          slot_label: string
          slot_type: string
          source_id: string | null
          sport: string | null
        }
        ComputedFields: never
        Insert: {
          ask_price: number
          break_ref: string
          break_title: string
          break_url?: string | null
          configuration?: string | null
          id?: string
          is_available?: boolean | null
          matched_product_id?: string | null
          observation_id?: string | null
          observed_at?: string
          resolved_player_id?: string | null
          resolved_team?: string | null
          shop: string
          slot_label: string
          slot_type: string
          source_id?: string | null
          sport?: string | null
        }
        Update: {
          ask_price?: number
          break_ref?: string
          break_title?: string
          break_url?: string | null
          configuration?: string | null
          id?: string
          is_available?: boolean | null
          matched_product_id?: string | null
          observation_id?: string | null
          observed_at?: string
          resolved_player_id?: string | null
          resolved_team?: string | null
          shop?: string
          slot_label?: string
          slot_type?: string
          source_id?: string | null
          sport?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "breaker_slot_asks_matched_product_id_fkey"
            columns: ["matched_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "breaker_slot_asks_observation_id_fkey"
            columns: ["observation_id"]
            isOneToOne: false
            referencedRelation: "market_observations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "breaker_slot_asks_resolved_player_id_fkey"
            columns: ["resolved_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "breaker_slot_asks_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "break_feed_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      breakerz_sentiment_history: {
        Row: {
          confidence: number | null
          created_at: string
          id: string
          new_note: string | null
          new_score: number | null
          player_id: string
          player_product_id: string | null
          prev_note: string | null
          prev_score: number | null
          source: string
          source_narrative: string | null
          source_pending_id: string | null
          source_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          created_at?: string
          id?: string
          new_note?: string | null
          new_score?: number | null
          player_id: string
          player_product_id?: string | null
          prev_note?: string | null
          prev_score?: number | null
          source?: string
          source_narrative?: string | null
          source_pending_id?: string | null
          source_user_id?: string | null
        }
        Update: {
          confidence?: number | null
          created_at?: string
          id?: string
          new_note?: string | null
          new_score?: number | null
          player_id?: string
          player_product_id?: string | null
          prev_note?: string | null
          prev_score?: number | null
          source?: string
          source_narrative?: string | null
          source_pending_id?: string | null
          source_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "breakerz_sentiment_history_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "breakerz_sentiment_history_player_product_id_fkey"
            columns: ["player_product_id"]
            isOneToOne: false
            referencedRelation: "player_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "breakerz_sentiment_history_source_pending_id_fkey"
            columns: ["source_pending_id"]
            isOneToOne: false
            referencedRelation: "pending_insights"
            referencedColumns: ["id"]
          },
        ]
      }
      ch_additions: {
        Row: {
          added_date: string
          card_count: number
          category: string
          fetched_at: string
          id: string
          set_name: string
          subset: string
          variants: string
        }
        ComputedFields: never
        Insert: {
          added_date: string
          card_count?: number
          category?: string
          fetched_at?: string
          id?: string
          set_name?: string
          subset?: string
          variants?: string
        }
        Update: {
          added_date?: string
          card_count?: number
          category?: string
          fetched_at?: string
          id?: string
          set_name?: string
          subset?: string
          variants?: string
        }
        Relationships: []
      }
      ch_price_cache: {
        Row: {
          cardhedger_card_id: string
          confidence: number | null
          fetched_at: string
          psa10_price: number | null
          psa9_price: number | null
          raw_price: number | null
        }
        ComputedFields: never
        Insert: {
          cardhedger_card_id: string
          confidence?: number | null
          fetched_at?: string
          psa10_price?: number | null
          psa9_price?: number | null
          raw_price?: number | null
        }
        Update: {
          cardhedger_card_id?: string
          confidence?: number | null
          fetched_at?: string
          psa10_price?: number | null
          psa9_price?: number | null
          raw_price?: number | null
        }
        Relationships: []
      }
      ch_set_cache: {
        Row: {
          card_description: string | null
          card_id: string
          category: string | null
          ch_set_name: string
          fetched_at: string
          id: string
          number: string | null
          player_name: string | null
          rookie: boolean | null
          variant: string | null
          year: string | null
        }
        ComputedFields: never
        Insert: {
          card_description?: string | null
          card_id: string
          category?: string | null
          ch_set_name: string
          fetched_at?: string
          id?: string
          number?: string | null
          player_name?: string | null
          rookie?: boolean | null
          variant?: string | null
          year?: string | null
        }
        Update: {
          card_description?: string | null
          card_id?: string
          category?: string | null
          ch_set_name?: string
          fetched_at?: string
          id?: string
          number?: string | null
          player_name?: string | null
          rookie?: boolean | null
          variant?: string | null
          year?: string | null
        }
        Relationships: []
      }
      ch_set_refresh_log: {
        Row: {
          cards_fetched: number | null
          ch_set_name: string
          completed_at: string | null
          error: string | null
          id: string
          pages_fetched: number | null
          product_id: string | null
          started_at: string
          success: boolean | null
        }
        ComputedFields: never
        Insert: {
          cards_fetched?: number | null
          ch_set_name: string
          completed_at?: string | null
          error?: string | null
          id?: string
          pages_fetched?: number | null
          product_id?: string | null
          started_at?: string
          success?: boolean | null
        }
        Update: {
          cards_fetched?: number | null
          ch_set_name?: string
          completed_at?: string | null
          error?: string | null
          id?: string
          pages_fetched?: number | null
          product_id?: string | null
          started_at?: string
          success?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "ch_set_refresh_log_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      cron_run_log: {
        Row: {
          created_at: string
          cron_path: string
          details: Json | null
          duration_ms: number | null
          errors: number
          finished_at: string | null
          id: string
          ok: number
          processed: number
          skipped: number
          started_at: string
          success: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cron_path: string
          details?: Json | null
          duration_ms?: number | null
          errors?: number
          finished_at?: string | null
          id?: string
          ok?: number
          processed?: number
          skipped?: number
          started_at?: string
          success?: boolean
        }
        Update: {
          created_at?: string
          cron_path?: string
          details?: Json | null
          duration_ms?: number | null
          errors?: number
          finished_at?: string | null
          id?: string
          ok?: number
          processed?: number
          skipped?: number
          started_at?: string
          success?: boolean
        }
        Relationships: []
      }
      discord_contributors: {
        Row: {
          created_at: string
          discord_user_id: string
          display_name: string | null
          profile_id: string | null
          role: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discord_user_id: string
          display_name?: string | null
          profile_id?: string | null
          role?: string
        }
        Update: {
          created_at?: string
          discord_user_id?: string
          display_name?: string | null
          profile_id?: string | null
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "discord_contributors_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_cases: {
        Row: {
          actual: Json | null
          approved_status: string | null
          created_at: string
          diff: Json | null
          duration_ms: number | null
          error: string | null
          expected: Json | null
          id: string
          input_tokens: number | null
          output_tokens: number | null
          pending_insight_id: string | null
          run_id: string
          source_kind: string | null
          source_text: string | null
          verdict: string
        }
        ComputedFields: never
        Insert: {
          actual?: Json | null
          approved_status?: string | null
          created_at?: string
          diff?: Json | null
          duration_ms?: number | null
          error?: string | null
          expected?: Json | null
          id?: string
          input_tokens?: number | null
          output_tokens?: number | null
          pending_insight_id?: string | null
          run_id: string
          source_kind?: string | null
          source_text?: string | null
          verdict: string
        }
        Update: {
          actual?: Json | null
          approved_status?: string | null
          created_at?: string
          diff?: Json | null
          duration_ms?: number | null
          error?: string | null
          expected?: Json | null
          id?: string
          input_tokens?: number | null
          output_tokens?: number | null
          pending_insight_id?: string | null
          run_id?: string
          source_kind?: string | null
          source_text?: string | null
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "eval_cases_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "eval_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_runs: {
        Row: {
          drift: number
          duration_ms: number | null
          effort: string
          empty_cases: number
          error: string | null
          errored: number
          est_cost_usd: number | null
          finished_at: string | null
          id: string
          input_tokens: number
          matched: number
          mismatched: number
          model: string
          notes: string | null
          output_tokens: number
          started_at: string
          status: string
          suite: string
          total_cases: number
        }
        ComputedFields: never
        Insert: {
          drift?: number
          duration_ms?: number | null
          effort: string
          empty_cases?: number
          error?: string | null
          errored?: number
          est_cost_usd?: number | null
          finished_at?: string | null
          id?: string
          input_tokens?: number
          matched?: number
          mismatched?: number
          model: string
          notes?: string | null
          output_tokens?: number
          started_at?: string
          status?: string
          suite: string
          total_cases?: number
        }
        Update: {
          drift?: number
          duration_ms?: number | null
          effort?: string
          empty_cases?: number
          error?: string | null
          errored?: number
          est_cost_usd?: number | null
          finished_at?: string | null
          id?: string
          input_tokens?: number
          matched?: number
          mismatched?: number
          model?: string
          notes?: string | null
          output_tokens?: number
          started_at?: string
          status?: string
          suite?: string
          total_cases?: number
        }
        Relationships: []
      }
      feature_flags: {
        Row: {
          description: string | null
          enabled: boolean
          key: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          enabled?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          description?: string | null
          enabled?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      market_observations: {
        Row: {
          confidence: number | null
          expires_at: string
          id: string
          observation_type: string
          observed_at: string
          payload: NonNullable<Json>
          product_id: string | null
          scope_id: string | null
          scope_team: string | null
          scope_type: string
          source_narrative: string
          source_pending_id: string | null
          source_user_id: string
          superseded_at: string | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          expires_at?: string
          id?: string
          observation_type: string
          observed_at?: string
          payload: NonNullable<Json>
          product_id?: string | null
          scope_id?: string | null
          scope_team?: string | null
          scope_type: string
          source_narrative: string
          source_pending_id?: string | null
          source_user_id: string
          superseded_at?: string | null
        }
        Update: {
          confidence?: number | null
          expires_at?: string
          id?: string
          observation_type?: string
          observed_at?: string
          payload?: NonNullable<Json>
          product_id?: string | null
          scope_id?: string | null
          scope_team?: string | null
          scope_type?: string
          source_narrative?: string
          source_pending_id?: string | null
          source_user_id?: string
          superseded_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "market_observations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_observations_source_pending_id_fkey"
            columns: ["source_pending_id"]
            isOneToOne: false
            referencedRelation: "pending_insights"
            referencedColumns: ["id"]
          },
        ]
      }
      pending_insights: {
        Row: {
          created_at: string
          discord_channel_id: string
          discord_message_id: string | null
          expires_at: string
          id: string
          parsed_updates: NonNullable<Json>
          resolved_at: string | null
          source_attachments: Json | null
          source_kind: string
          source_text: string
          source_user_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discord_channel_id: string
          discord_message_id?: string | null
          expires_at?: string
          id?: string
          parsed_updates: NonNullable<Json>
          resolved_at?: string | null
          source_attachments?: Json | null
          source_kind?: string
          source_text: string
          source_user_id: string
          status?: string
        }
        Update: {
          created_at?: string
          discord_channel_id?: string
          discord_message_id?: string | null
          expires_at?: string
          id?: string
          parsed_updates?: NonNullable<Json>
          resolved_at?: string | null
          source_attachments?: Json | null
          source_kind?: string
          source_text?: string
          source_user_id?: string
          status?: string
        }
        Relationships: []
      }
      player_product_ev_snapshots: {
        Row: {
          captured_on: string
          created_at: string
          ev_mid: number
          player_product_id: string
          variants_priced: number | null
        }
        ComputedFields: never
        Insert: {
          captured_on?: string
          created_at?: string
          ev_mid: number
          player_product_id: string
          variants_priced?: number | null
        }
        Update: {
          captured_on?: string
          created_at?: string
          ev_mid?: number
          player_product_id?: string
          variants_priced?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "player_product_ev_snapshots_player_product_id_fkey"
            columns: ["player_product_id"]
            isOneToOne: false
            referencedRelation: "player_products"
            referencedColumns: ["id"]
          },
        ]
      }
      player_product_variants: {
        Row: {
          bd_only_sets: number
          breaker_odds: string | null
          card_number: string | null
          cardhedger_card_id: string | null
          created_at: string
          hobby_odds: string | null
          hobby_sets: number
          id: string
          is_sp: boolean
          jumbo_odds: number | null
          jumbo_sets: number
          match_confidence: number | null
          match_tier: string | null
          player_product_id: string
          print_run: number | null
          variant_name: string
        }
        ComputedFields: never
        Insert: {
          bd_only_sets?: number
          breaker_odds?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          created_at?: string
          hobby_odds?: string | null
          hobby_sets?: number
          id?: string
          is_sp?: boolean
          jumbo_odds?: number | null
          jumbo_sets?: number
          match_confidence?: number | null
          match_tier?: string | null
          player_product_id: string
          print_run?: number | null
          variant_name: string
        }
        Update: {
          bd_only_sets?: number
          breaker_odds?: string | null
          card_number?: string | null
          cardhedger_card_id?: string | null
          created_at?: string
          hobby_odds?: string | null
          hobby_sets?: number
          id?: string
          is_sp?: boolean
          jumbo_odds?: number | null
          jumbo_sets?: number
          match_confidence?: number | null
          match_tier?: string | null
          player_product_id?: string
          print_run?: number | null
          variant_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_product_variants_player_product_id_fkey"
            columns: ["player_product_id"]
            isOneToOne: false
            referencedRelation: "player_products"
            referencedColumns: ["id"]
          },
        ]
      }
      player_products: {
        Row: {
          bd_only_sets: number | null
          breakerz_note: string | null
          breakerz_score: number | null
          buzz_score: number | null
          c_score: number | null
          cardhedger_card_id: string | null
          checklist_card_numbers: string[] | null
          created_at: string | null
          ev_override: number | null
          ev_override_note: string | null
          ev_override_set_at: string | null
          ev_override_set_by: string | null
          hobby_sets: number | null
          id: string
          insert_only: boolean | null
          player_id: string | null
          pre_release_base_ev: number | null
          product_id: string | null
          total_sets: number | null
        }
        ComputedFields: never
        Insert: {
          bd_only_sets?: number | null
          breakerz_note?: string | null
          breakerz_score?: number | null
          buzz_score?: number | null
          c_score?: number | null
          cardhedger_card_id?: string | null
          checklist_card_numbers?: string[] | null
          created_at?: string | null
          ev_override?: number | null
          ev_override_note?: string | null
          ev_override_set_at?: string | null
          ev_override_set_by?: string | null
          hobby_sets?: number | null
          id?: string
          insert_only?: boolean | null
          player_id?: string | null
          pre_release_base_ev?: number | null
          product_id?: string | null
          total_sets?: never
        }
        Update: {
          bd_only_sets?: number | null
          breakerz_note?: string | null
          breakerz_score?: number | null
          buzz_score?: number | null
          c_score?: number | null
          cardhedger_card_id?: string | null
          checklist_card_numbers?: string[] | null
          created_at?: string | null
          ev_override?: number | null
          ev_override_note?: string | null
          ev_override_set_at?: string | null
          ev_override_set_by?: string | null
          hobby_sets?: number | null
          id?: string
          insert_only?: boolean | null
          player_id?: string | null
          pre_release_base_ev?: number | null
          product_id?: string | null
          total_sets?: never
        }
        Relationships: [
          {
            foreignKeyName: "player_products_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      player_risk_flags: {
        Row: {
          cleared_at: string | null
          confidence: number | null
          created_at: string
          flag_type: string
          id: string
          note: string
          player_id: string
          source_narrative: string | null
          source_pending_id: string | null
          source_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          cleared_at?: string | null
          confidence?: number | null
          created_at?: string
          flag_type: string
          id?: string
          note: string
          player_id: string
          source_narrative?: string | null
          source_pending_id?: string | null
          source_user_id?: string | null
        }
        Update: {
          cleared_at?: string | null
          confidence?: number | null
          created_at?: string
          flag_type?: string
          id?: string
          note?: string
          player_id?: string
          source_narrative?: string | null
          source_pending_id?: string | null
          source_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "player_risk_flags_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_risk_flags_source_pending_id_fkey"
            columns: ["source_pending_id"]
            isOneToOne: false
            referencedRelation: "pending_insights"
            referencedColumns: ["id"]
          },
        ]
      }
      players: {
        Row: {
          created_at: string | null
          id: string
          is_high_volatility: boolean
          is_icon: boolean
          is_rookie: boolean | null
          name: string
          prospect_rank: number | null
          prospect_rank_source: string | null
          prospect_rank_updated_at: string | null
          prospect_status: string | null
          sport_id: string | null
          team: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          is_high_volatility?: boolean
          is_icon?: boolean
          is_rookie?: boolean | null
          name: string
          prospect_rank?: number | null
          prospect_rank_source?: string | null
          prospect_rank_updated_at?: string | null
          prospect_status?: string | null
          sport_id?: string | null
          team?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          is_high_volatility?: boolean
          is_icon?: boolean
          is_rookie?: boolean | null
          name?: string
          prospect_rank?: number | null
          prospect_rank_source?: string | null
          prospect_rank_updated_at?: string | null
          prospect_status?: string | null
          sport_id?: string | null
          team?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "players_sport_id_fkey"
            columns: ["sport_id"]
            isOneToOne: false
            referencedRelation: "sports"
            referencedColumns: ["id"]
          },
        ]
      }
      pre_release_player_snapshots: {
        Row: {
          fetched_at: string
          has_history: boolean
          id: string
          player_product_id: string
          psa10_avg_90d: number | null
          psa10_sales_90d: number | null
          psa9_avg_90d: number | null
          psa9_sales_90d: number | null
          raw_avg_90d: number | null
          raw_sales_90d: number | null
        }
        ComputedFields: never
        Insert: {
          fetched_at?: string
          has_history?: boolean
          id?: string
          player_product_id: string
          psa10_avg_90d?: number | null
          psa10_sales_90d?: number | null
          psa9_avg_90d?: number | null
          psa9_sales_90d?: number | null
          raw_avg_90d?: number | null
          raw_sales_90d?: number | null
        }
        Update: {
          fetched_at?: string
          has_history?: boolean
          id?: string
          player_product_id?: string
          psa10_avg_90d?: number | null
          psa10_sales_90d?: number | null
          psa9_avg_90d?: number | null
          psa9_sales_90d?: number | null
          raw_avg_90d?: number | null
          raw_sales_90d?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pre_release_player_snapshots_player_product_id_fkey"
            columns: ["player_product_id"]
            isOneToOne: true
            referencedRelation: "player_products"
            referencedColumns: ["id"]
          },
        ]
      }
      pricing_cache: {
        Row: {
          cardhedger_card_id: string | null
          confidence: number | null
          ev_high: number | null
          ev_low: number | null
          ev_mid: number | null
          expires_at: string | null
          fetched_at: string | null
          id: string
          player_product_id: string | null
          pricing_basis: string | null
          raw_comps: Json | null
          variants_priced: number | null
          variants_total: number | null
        }
        ComputedFields: never
        Insert: {
          cardhedger_card_id?: string | null
          confidence?: number | null
          ev_high?: number | null
          ev_low?: number | null
          ev_mid?: number | null
          expires_at?: string | null
          fetched_at?: string | null
          id?: string
          player_product_id?: string | null
          pricing_basis?: string | null
          raw_comps?: Json | null
          variants_priced?: number | null
          variants_total?: number | null
        }
        Update: {
          cardhedger_card_id?: string | null
          confidence?: number | null
          ev_high?: number | null
          ev_low?: number | null
          ev_mid?: number | null
          expires_at?: string | null
          fetched_at?: string | null
          id?: string
          player_product_id?: string | null
          pricing_basis?: string | null
          raw_comps?: Json | null
          variants_priced?: number | null
          variants_total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pricing_cache_player_product_id_fkey"
            columns: ["player_product_id"]
            isOneToOne: true
            referencedRelation: "player_products"
            referencedColumns: ["id"]
          },
        ]
      }
      pricing_feedback: {
        Row: {
          category: string | null
          created_at: string
          entity_id: string
          entity_type: string
          id: string
          notes: string | null
          page_url: string | null
          product_id: string | null
          rating: string
          resolution_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          surface: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          entity_id: string
          entity_type: string
          id?: string
          notes?: string | null
          page_url?: string | null
          product_id?: string | null
          rating: string
          resolution_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          surface: string
          user_id?: string | null
        }
        Update: {
          category?: string | null
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: string
          notes?: string | null
          page_url?: string | null
          product_id?: string | null
          rating?: string
          resolution_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          surface?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pricing_feedback_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_chase_cards: {
        Row: {
          created_at: string
          display_name: string | null
          display_order: number
          hit_at: string | null
          hit_reported_by: string | null
          id: string
          is_hit: boolean
          odds_display: string | null
          player_product_id: string
          product_id: string
          type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          display_order?: number
          hit_at?: string | null
          hit_reported_by?: string | null
          id?: string
          is_hit?: boolean
          odds_display?: string | null
          player_product_id: string
          product_id: string
          type: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          display_order?: number
          hit_at?: string | null
          hit_reported_by?: string | null
          id?: string
          is_hit?: boolean
          odds_display?: string | null
          player_product_id?: string
          product_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_chase_cards_player_product_id_fkey"
            columns: ["player_product_id"]
            isOneToOne: false
            referencedRelation: "player_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_chase_cards_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          anchor_config_notes: string | null
          anchor_strategy: string
          anchor_variant_patterns: string[]
          bd_am_case_cost: number | null
          bd_autos_per_case: number | null
          bd_case_cost: number | null
          ch_set_name: string | null
          compression_gamma: number | null
          created_at: string | null
          editorial_urls: string[] | null
          has_odds: boolean
          hobby_am_case_cost: number | null
          hobby_autos_per_case: number | null
          hobby_case_cost: number | null
          id: string
          is_active: boolean | null
          jumbo_am_case_cost: number | null
          jumbo_autos_per_case: number | null
          jumbo_case_cost: number | null
          lifecycle_status: Database["public"]["Enums"]["product_lifecycle"]
          live_since: string | null
          manufacturer: string | null
          name: string
          previous_product_id: string | null
          product_line: string | null
          release_date: string | null
          slug: string
          sport_id: string | null
          waxstat_bd_url: string | null
          waxstat_hobby_url: string | null
          waxstat_jumbo_url: string | null
          year: string | null
        }
        ComputedFields: never
        Insert: {
          anchor_config_notes?: string | null
          anchor_strategy?: string
          anchor_variant_patterns?: string[]
          bd_am_case_cost?: number | null
          bd_autos_per_case?: number | null
          bd_case_cost?: number | null
          ch_set_name?: string | null
          compression_gamma?: number | null
          created_at?: string | null
          editorial_urls?: string[] | null
          has_odds?: boolean
          hobby_am_case_cost?: number | null
          hobby_autos_per_case?: number | null
          hobby_case_cost?: number | null
          id?: string
          is_active?: boolean | null
          jumbo_am_case_cost?: number | null
          jumbo_autos_per_case?: number | null
          jumbo_case_cost?: number | null
          lifecycle_status?: Database["public"]["Enums"]["product_lifecycle"]
          live_since?: string | null
          manufacturer?: string | null
          name: string
          previous_product_id?: string | null
          product_line?: string | null
          release_date?: string | null
          slug: string
          sport_id?: string | null
          waxstat_bd_url?: string | null
          waxstat_hobby_url?: string | null
          waxstat_jumbo_url?: string | null
          year?: string | null
        }
        Update: {
          anchor_config_notes?: string | null
          anchor_strategy?: string
          anchor_variant_patterns?: string[]
          bd_am_case_cost?: number | null
          bd_autos_per_case?: number | null
          bd_case_cost?: number | null
          ch_set_name?: string | null
          compression_gamma?: number | null
          created_at?: string | null
          editorial_urls?: string[] | null
          has_odds?: boolean
          hobby_am_case_cost?: number | null
          hobby_autos_per_case?: number | null
          hobby_case_cost?: number | null
          id?: string
          is_active?: boolean | null
          jumbo_am_case_cost?: number | null
          jumbo_autos_per_case?: number | null
          jumbo_case_cost?: number | null
          lifecycle_status?: Database["public"]["Enums"]["product_lifecycle"]
          live_since?: string | null
          manufacturer?: string | null
          name?: string
          previous_product_id?: string | null
          product_line?: string | null
          release_date?: string | null
          slug?: string
          sport_id?: string | null
          waxstat_bd_url?: string | null
          waxstat_hobby_url?: string | null
          waxstat_jumbo_url?: string | null
          year?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_previous_product_id_fkey"
            columns: ["previous_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_sport_id_fkey"
            columns: ["sport_id"]
            isOneToOne: false
            referencedRelation: "sports"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          analyses_reset_at: string
          analyses_used: number
          avatar_url: string | null
          best_pull: string | null
          chasing_players: string[] | null
          chasing_teams: string[] | null
          collecting_eras: string[] | null
          created_at: string | null
          current_period_end: string | null
          experience_level: string | null
          favorite_sports: string[] | null
          first_name: string | null
          full_name: string | null
          id: string
          is_over_18: boolean | null
          last_name: string | null
          monthly_spend: string | null
          onboarding_completed_at: string | null
          primary_platform: string | null
          privacy_accepted_at: string | null
          privacy_version: string | null
          referral_source: string | null
          runs_breaks: boolean | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_plan: string
          subscription_status: string
          terms_accepted_at: string | null
          terms_version: string | null
        }
        ComputedFields: never
        Insert: {
          analyses_reset_at?: string
          analyses_used?: number
          avatar_url?: string | null
          best_pull?: string | null
          chasing_players?: string[] | null
          chasing_teams?: string[] | null
          collecting_eras?: string[] | null
          created_at?: string | null
          current_period_end?: string | null
          experience_level?: string | null
          favorite_sports?: string[] | null
          first_name?: string | null
          full_name?: string | null
          id: string
          is_over_18?: boolean | null
          last_name?: string | null
          monthly_spend?: string | null
          onboarding_completed_at?: string | null
          primary_platform?: string | null
          privacy_accepted_at?: string | null
          privacy_version?: string | null
          referral_source?: string | null
          runs_breaks?: boolean | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_plan?: string
          subscription_status?: string
          terms_accepted_at?: string | null
          terms_version?: string | null
        }
        Update: {
          analyses_reset_at?: string
          analyses_used?: number
          avatar_url?: string | null
          best_pull?: string | null
          chasing_players?: string[] | null
          chasing_teams?: string[] | null
          collecting_eras?: string[] | null
          created_at?: string | null
          current_period_end?: string | null
          experience_level?: string | null
          favorite_sports?: string[] | null
          first_name?: string | null
          full_name?: string | null
          id?: string
          is_over_18?: boolean | null
          last_name?: string | null
          monthly_spend?: string | null
          onboarding_completed_at?: string | null
          primary_platform?: string | null
          privacy_accepted_at?: string | null
          privacy_version?: string | null
          referral_source?: string | null
          runs_breaks?: boolean | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_plan?: string
          subscription_status?: string
          terms_accepted_at?: string | null
          terms_version?: string | null
        }
        Relationships: []
      }
      prospect_rankings: {
        Row: {
          captured_at: string
          created_at: string
          id: string
          player_id: string
          rank_scope: string
          rank_value: number
          source: string
          source_url: string | null
        }
        ComputedFields: never
        Insert: {
          captured_at?: string
          created_at?: string
          id?: string
          player_id: string
          rank_scope?: string
          rank_value: number
          source: string
          source_url?: string | null
        }
        Update: {
          captured_at?: string
          created_at?: string
          id?: string
          player_id?: string
          rank_scope?: string
          rank_value?: number
          source?: string
          source_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prospect_rankings_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      snapshot_predupe_20261129: {
        Row: {
          confidence: number | null
          ev_high: number | null
          ev_low: number | null
          ev_mid: number | null
          fetched_at: string | null
          insert_only: boolean | null
          is_active: boolean | null
          player_name: string | null
          player_product_id: string | null
          product_id: string | null
          product_name: string | null
          snapshot_at: string | null
          team: string | null
          variants_distinct: number | null
          variants_priced: number | null
          variants_stored: number | null
          variants_total: number | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          ev_high?: number | null
          ev_low?: number | null
          ev_mid?: number | null
          fetched_at?: string | null
          insert_only?: boolean | null
          is_active?: boolean | null
          player_name?: string | null
          player_product_id?: string | null
          product_id?: string | null
          product_name?: string | null
          snapshot_at?: string | null
          team?: string | null
          variants_distinct?: number | null
          variants_priced?: number | null
          variants_stored?: number | null
          variants_total?: number | null
        }
        Update: {
          confidence?: number | null
          ev_high?: number | null
          ev_low?: number | null
          ev_mid?: number | null
          fetched_at?: string | null
          insert_only?: boolean | null
          is_active?: boolean | null
          player_name?: string | null
          player_product_id?: string | null
          product_id?: string | null
          product_name?: string | null
          snapshot_at?: string | null
          team?: string | null
          variants_distinct?: number | null
          variants_priced?: number | null
          variants_stored?: number | null
          variants_total?: number | null
        }
        Relationships: []
      }
      sports: {
        Row: {
          id: string
          name: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
          slug: string
        }
        Update: {
          id?: string
          name?: string
          slug?: string
        }
        Relationships: []
      }
      topps_launch_docs: {
        Row: {
          doc_type: string
          first_seen_at: string
          label: string | null
          last_seen_at: string
          launch_slug: string | null
          launch_start: string | null
          launch_title: string | null
          match_reason: string | null
          matched_product_id: string | null
          published_at: string | null
          url: string
          url_key: string
          version: string | null
        }
        ComputedFields: never
        Insert: {
          doc_type: string
          first_seen_at?: string
          label?: string | null
          last_seen_at?: string
          launch_slug?: string | null
          launch_start?: string | null
          launch_title?: string | null
          match_reason?: string | null
          matched_product_id?: string | null
          published_at?: string | null
          url: string
          url_key: string
          version?: string | null
        }
        Update: {
          doc_type?: string
          first_seen_at?: string
          label?: string | null
          last_seen_at?: string
          launch_slug?: string | null
          launch_start?: string | null
          launch_title?: string | null
          match_reason?: string | null
          matched_product_id?: string | null
          published_at?: string | null
          url?: string
          url_key?: string
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "topps_launch_docs_matched_product_id_fkey"
            columns: ["matched_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      tracked_sources: {
        Row: {
          cadence: string
          created_at: string
          discord_channel_id: string | null
          id: string
          last_error: string | null
          last_scraped_at: string | null
          next_scrape_at: string | null
          note: string | null
          scope: string | null
          status: string
          stop_at: string | null
          submitted_by: string
          url: string
        }
        ComputedFields: never
        Insert: {
          cadence: string
          created_at?: string
          discord_channel_id?: string | null
          id?: string
          last_error?: string | null
          last_scraped_at?: string | null
          next_scrape_at?: string | null
          note?: string | null
          scope?: string | null
          status?: string
          stop_at?: string | null
          submitted_by: string
          url: string
        }
        Update: {
          cadence?: string
          created_at?: string
          discord_channel_id?: string | null
          id?: string
          last_error?: string | null
          last_scraped_at?: string | null
          next_scrape_at?: string | null
          note?: string | null
          scope?: string | null
          status?: string
          stop_at?: string | null
          submitted_by?: string
          url?: string
        }
        Relationships: []
      }
      upcoming_break_snapshots: {
        Row: {
          id: string
          kind: string
          matched_product_id: string | null
          observed_at: string
          price: number | null
          source_ref: string
          spots_available: number | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          kind: string
          matched_product_id?: string | null
          observed_at?: string
          price?: number | null
          source_ref: string
          spots_available?: number | null
        }
        Update: {
          id?: string
          kind?: string
          matched_product_id?: string | null
          observed_at?: string
          price?: number | null
          source_ref?: string
          spots_available?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "upcoming_break_snapshots_matched_product_id_fkey"
            columns: ["matched_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      upcoming_breaks: {
        Row: {
          break_date_label: string | null
          breaker: string | null
          configuration: string | null
          disappeared_at: string | null
          first_seen_at: string
          id: string
          kind: string
          last_seen_at: string
          match_confidence: string | null
          match_reason: string | null
          matched_product_id: string | null
          price: number | null
          raw: Json | null
          source_id: string
          source_ref: string
          sport: string | null
          spots_available: number | null
          title: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          break_date_label?: string | null
          breaker?: string | null
          configuration?: string | null
          disappeared_at?: string | null
          first_seen_at?: string
          id?: string
          kind: string
          last_seen_at?: string
          match_confidence?: string | null
          match_reason?: string | null
          matched_product_id?: string | null
          price?: number | null
          raw?: Json | null
          source_id: string
          source_ref: string
          sport?: string | null
          spots_available?: number | null
          title: string
          url?: string | null
        }
        Update: {
          break_date_label?: string | null
          breaker?: string | null
          configuration?: string | null
          disappeared_at?: string | null
          first_seen_at?: string
          id?: string
          kind?: string
          last_seen_at?: string
          match_confidence?: string | null
          match_reason?: string | null
          matched_product_id?: string | null
          price?: number | null
          raw?: Json | null
          source_id?: string
          source_ref?: string
          sport?: string | null
          spots_available?: number | null
          title?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "upcoming_breaks_matched_product_id_fkey"
            columns: ["matched_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "upcoming_breaks_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "break_feed_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      user_breaks: {
        Row: {
          analysis_feedback: string | null
          ask_price: number
          break_type: string | null
          completed_at: string | null
          created_at: string
          extra_player_product_ids: string[]
          formats: NonNullable<Json>
          id: string
          is_test: boolean
          num_cases: number | null
          outcome: string | null
          outcome_notes: string | null
          platform: string
          platform_other: string | null
          product_id: string
          snapshot_analysis: string | null
          snapshot_fair_value: number | null
          snapshot_hv_players: string[] | null
          snapshot_risk_flags: Json | null
          snapshot_signal: string | null
          snapshot_top_players: Json | null
          snapshot_value_pct: number | null
          status: string
          team: string | null
          teams: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          analysis_feedback?: string | null
          ask_price: number
          break_type?: string | null
          completed_at?: string | null
          created_at?: string
          extra_player_product_ids?: string[]
          formats?: NonNullable<Json>
          id?: string
          is_test?: boolean
          num_cases?: number | null
          outcome?: string | null
          outcome_notes?: string | null
          platform: string
          platform_other?: string | null
          product_id: string
          snapshot_analysis?: string | null
          snapshot_fair_value?: number | null
          snapshot_hv_players?: string[] | null
          snapshot_risk_flags?: Json | null
          snapshot_signal?: string | null
          snapshot_top_players?: Json | null
          snapshot_value_pct?: number | null
          status?: string
          team?: string | null
          teams?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          analysis_feedback?: string | null
          ask_price?: number
          break_type?: string | null
          completed_at?: string | null
          created_at?: string
          extra_player_product_ids?: string[]
          formats?: NonNullable<Json>
          id?: string
          is_test?: boolean
          num_cases?: number | null
          outcome?: string | null
          outcome_notes?: string | null
          platform?: string
          platform_other?: string | null
          product_id?: string
          snapshot_analysis?: string | null
          snapshot_fair_value?: number | null
          snapshot_hv_players?: string[] | null
          snapshot_risk_flags?: Json | null
          snapshot_signal?: string | null
          snapshot_top_players?: Json | null
          snapshot_value_pct?: number | null
          status?: string
          team?: string | null
          teams?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_breaks_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_breaks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_chase_list: {
        Row: {
          added_at: string
          player_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          player_id: string
          user_id: string
        }
        Update: {
          added_at?: string
          player_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_chase_list_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      waitlist: {
        Row: {
          converted_at: string | null
          created_at: string | null
          email: string
          full_name: string | null
          id: string
          invite_code: string | null
          invite_sent_at: string | null
          notes: string | null
          status: string
          use_case: string | null
        }
        ComputedFields: never
        Insert: {
          converted_at?: string | null
          created_at?: string | null
          email: string
          full_name?: string | null
          id?: string
          invite_code?: string | null
          invite_sent_at?: string | null
          notes?: string | null
          status?: string
          use_case?: string | null
        }
        Update: {
          converted_at?: string | null
          created_at?: string | null
          email?: string
          full_name?: string | null
          id?: string
          invite_code?: string | null
          invite_sent_at?: string | null
          notes?: string | null
          status?: string
          use_case?: string | null
        }
        Relationships: []
      }
      waxstat_pricing_snapshots: {
        Row: {
          avg_price: number | null
          error_message: string | null
          fetched_at: string
          format: string
          high_30d: number | null
          id: string
          low_30d: number | null
          product_id: string
          source_url: string
          trend_7d: number | null
        }
        ComputedFields: never
        Insert: {
          avg_price?: number | null
          error_message?: string | null
          fetched_at?: string
          format: string
          high_30d?: number | null
          id?: string
          low_30d?: number | null
          product_id: string
          source_url: string
          trend_7d?: number | null
        }
        Update: {
          avg_price?: number | null
          error_message?: string | null
          fetched_at?: string
          format?: string
          high_30d?: number | null
          id?: string
          low_30d?: number | null
          product_id?: string
          source_url?: string
          trend_7d?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "waxstat_pricing_snapshots_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      check_data_invariants: {
        Args: Record<PropertyKey, never>
        Returns: {
          budget: number
          invariant: string
          note: string
          violations: number
        }[]
      }
      get_ch_coverage: {
        Args: { p_cutoff: string; p_product_id: string }
        Returns: {
          cached_fresh: number
          cached_stale: number
          cached_total: number
          cards_all_null: number
          cards_with_prices: number
          conf_count: number
          conf_sum: number
          distinct_card_ids: number
          last_priced: string
          pc_fresh: number
          pc_stale: number
          pp_priced: number
          pp_total: number
        }[]
      }
      team_ev_trend: {
        Args: { p_days?: number; p_product_id: string }
        Returns: {
          ev_now: number
          ev_then: number
          team: string
        }[]
      }
      topps_stale_checklists: {
        Args: Record<PropertyKey, never>
        Returns: {
          days_behind: number
          doc_label: string
          doc_url: string
          is_active: boolean
          product_id: string
          product_name: string
          published_at: string
          variant_count: number
          variants_built_at: string
        }[]
      }
      upsert_ch_price_cache_preserving_nulls: {
        Args: { rows: Json }
        Returns: undefined
      }
    }
    Enums: {
      product_lifecycle: "pre_release" | "live" | "dormant"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      product_lifecycle: ["pre_release", "live", "dormant"],
    },
  },
} as const
