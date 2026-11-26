// Display contracts for unavailable legacy history; no API transport.
export interface MeditationSession {
  id: string;
  practice_id: string | null;
  session_type: string;
  status: 'in_progress' | 'paused' | 'completed' | 'abandoned';
  planned_duration_seconds: number;
  active_duration_seconds: number;
  last_position_seconds: number;
  started_at: string;
  version: number;
  completion_percentage: number;
}

export interface MeditationHistory {
  sessions: MeditationSession[];
  preferences: {
    preferred_language: string;
    preferred_duration_seconds: number;
    ambient_enabled: boolean;
    bell_enabled: boolean;
    timer_visible: boolean;
    breathing_animation_enabled: boolean;
  } | null;
  progress: {
    current_xp: number;
    level_number: number;
    level_name: string;
    current_streak: number;
    total_meditation_sessions: number;
    total_meditation_minutes: number;
  } | null;
  reflections: Array<{
    meditation_session_id: string;
    mood: string | null;
    reflection_text: string | null;
    intention_text: string | null;
  }>;
}

