export type UserRole = "fan" | "admin";

export type MatchStatusType = "UPCOMING" | "LIVE" | "COMPLETED";

export type ExtraTypeValue = "NONE" | "WIDE" | "NO_BALL" | "BYE" | "LEG_BYE";

export const PREDICTION_BUCKETS = ["0-5", "6-10", "11+"] as const;
export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number];

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface BallRecord {
  id: string;
  matchId: string;
  seq: number;
  innings: number;
  overNumber: number;
  ballNumber: number;
  runs: number;
  batsmanRuns: number;
  extras: number;
  extraType: ExtraTypeValue;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  batsman: string;
  bowler: string;
  createdAt: string;
  commentary?: string | null;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  wicketType: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface InningsScoreboard {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  currentOver: number;
  completedOvers: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  batters: BatterStats[];
  bowlers: BowlerStats[];
  recentBalls: Array<{
    seq: number;
    label: string;
    isWicket: boolean;
    isBoundary: boolean;
    isExtra: boolean;
  }>;
}

export interface MatchSummaryDTO {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  status: MatchStatusType;
  currentInnings: number;
  maxOvers: number;
  targetScore: number | null;
  latestSeq: number;
  scheduledAt?: string | null;
  completedAt?: string | null;
  innings1: InningsScoreboard;
  innings2: InningsScoreboard | null;
  activeScoreboard: InningsScoreboard;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  exactPredictions: number;
  adjacentPredictions: number;
  correctPredictions: number;
  totalPredictions: number;
}

export interface ChatMessageDTO {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface PredictionDTO {
  id: string;
  matchId: string;
  innings: number;
  overNumber: number;
  bucket: PredictionBucket;
  points: number | null;
  isScored: boolean;
  status: "open" | "locked" | "scored";
  createdAt: string;
}

export interface InningsSummaryDTO {
  innings: number;
  summary: string;
  highlights: string[];
  createdAt: string;
}

export type WebSocketServerEvent =
  | {
      type: "connected";
      matchId: string;
      replayedCount: number;
      latestSeq: number;
    }
  | {
      type: "ball";
      seq: number;
      ball: BallRecord;
    }
  | {
      type: "commentary";
      matchId: string;
      ballSeq: number;
      text: string;
    }
  | {
      type: "chat";
      matchId: string;
      message: ChatMessageDTO;
    }
  | {
      type: "prediction_submitted";
      matchId: string;
      innings: number;
      overNumber: number;
    }
  | {
      type: "prediction_scored";
      matchId: string;
      innings: number;
      overNumber: number;
      actualRuns: number;
      actualBucket: PredictionBucket;
    }
  | {
      type: "innings_summary";
      matchId: string;
      summary: InningsSummaryDTO;
    }
  | {
      type: "match_transition";
      matchId: string;
      title: string;
    }
  | {
      type: "error";
      message: string;
    };
