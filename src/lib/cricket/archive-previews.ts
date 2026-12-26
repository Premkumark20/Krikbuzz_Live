import { buildMatchSummary } from "@/lib/cricket/engine";
import { BallRecord, InningsSummaryDTO, MatchSummaryDTO } from "@/types/cricket";

interface ArchiveFixtureDef {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  resultText: string;
  balls: BallRecord[];
  summaries: InningsSummaryDTO[];
}

function makeArchiveBall(
  matchId: string,
  seq: number,
  innings: number,
  overNumber: number,
  ballNumber: number,
  batsman: string,
  bowler: string,
  runs: number,
  isWicket = false,
  wicketType: string | null = null,
  commentary?: string
): BallRecord {
  return {
    id: `${matchId}-b-${seq}`,
    matchId,
    seq,
    innings,
    overNumber,
    ballNumber,
    runs,
    batsmanRuns: runs,
    extras: 0,
    extraType: "NONE",
    isLegal: true,
    isWicket,
    wicketType,
    batsman,
    bowler,
    createdAt: "2026-12-25T14:30:00.000Z",
    commentary: commentary ?? null,
  };
}

const ARCHIVE_DEFS: ArchiveFixtureDef[] = [
  {
    id: "prev-1",
    title: "T20 International · Match 1",
    teamA: "India",
    teamB: "England",
    resultText: "India won by 14 runs",
    balls: [
      makeArchiveBall("prev-1", 1, 1, 1, 1, "R. Sharma", "J. Archer", 4, false, null, "0.1: Sharma punches Archer crisp through extra cover for four."),
      makeArchiveBall("prev-1", 2, 1, 1, 2, "R. Sharma", "J. Archer", 6, false, null, "0.2: SIX! Pulled effortlessly over fine leg by Sharma!"),
      makeArchiveBall("prev-1", 3, 1, 1, 3, "S. Yadav", "M. Wood", 4, false, null, "0.3: Yadav whips Wood past square leg to the boundary."),
      makeArchiveBall("prev-1", 4, 1, 1, 4, "S. Yadav", "M. Wood", 6, false, null, "0.4: Maximum! Yadav sends Wood high over deep midwicket."),
      makeArchiveBall("prev-1", 5, 1, 1, 5, "V. Kohli", "A. Rashid", 2, false, null, "0.5: Kohli works Rashid into the gap for a quick brace."),
      makeArchiveBall("prev-1", 6, 1, 1, 6, "R. Sharma", "A. Rashid", 0, true, "CAUGHT", "0.6: WICKET! Rashid tempts Sharma into the lofted sweep, caught at deep square."),
      makeArchiveBall("prev-1", 7, 2, 1, 1, "J. Buttler", "J. Bumrah", 4, false, null, "0.1: Buttler opens England's chase with a flowing cover drive."),
      makeArchiveBall("prev-1", 8, 2, 1, 2, "P. Salt", "M. Siraj", 1, false, null, "0.2: Salt taps Siraj to mid-on and sprints through."),
      makeArchiveBall("prev-1", 9, 2, 1, 3, "J. Buttler", "J. Bumrah", 0, true, "BOWLED", "0.3: WICKET! Bumrah fires a searing yorker right through Buttler's gate!"),
      makeArchiveBall("prev-1", 10, 2, 1, 4, "H. Brook", "K. Yadav", 2, false, null, "0.4: Brook sweeps Kuldeep for two to keep the chase alive."),
      makeArchiveBall("prev-1", 11, 2, 1, 5, "H. Brook", "J. Bumrah", 0, true, "LBW", "0.5: WICKET! Bumrah traps Brook plumb in front."),
      makeArchiveBall("prev-1", 12, 2, 1, 6, "L. Livingstone", "A. Patel", 1, false, null, "0.6: Single off the final ball; India seal victory by 14 runs."),
    ],
    summaries: [
      {
        innings: 1,
        summary: "India posted 22/1 in their opening burst led by S. Yadav and R. Sharma.",
        highlights: [
          "R. Sharma and S. Yadav struck early sixes inside the powerplay.",
          "A. Rashid broke through on the final ball of the over.",
          "India maintained an aggressive scoring rate above 11 runs per over.",
        ],
        createdAt: "2026-12-25T16:00:00.000Z",
      },
      {
        innings: 2,
        summary: "India defended the target as J. Bumrah struck twice with yorkers.",
        highlights: [
          "J. Bumrah dismissed J. Buttler and H. Brook in quick succession.",
          "England fell short as disciplined Indian bowling closed out the chase.",
          "India won by 14 runs in the opening T20.",
        ],
        createdAt: "2026-12-25T17:30:00.000Z",
      },
    ],
  },
  {
    id: "prev-2",
    title: "Southern Derby T20",
    teamA: "Sri Lanka",
    teamB: "Australia",
    resultText: "Australia won by 6 wickets",
    balls: [
      makeArchiveBall("prev-2", 1, 1, 1, 1, "P. Nissanka", "M. Starc", 4, false, null, "0.1: Nissanka steers Starc past point for four."),
      makeArchiveBall("prev-2", 2, 1, 1, 2, "K. Mendis", "M. Starc", 0, true, "CAUGHT_BEHIND", "0.2: WICKET! Starc finds the outside edge of Mendis."),
      makeArchiveBall("prev-2", 3, 1, 1, 3, "C. Asalanka", "P. Cummins", 6, false, null, "0.3: SIX! Asalanka launches Cummins over long-on."),
      makeArchiveBall("prev-2", 4, 1, 1, 4, "P. Nissanka", "A. Zampa", 2, false, null, "0.4: Nissanka cuts Zampa cleanly for two."),
      makeArchiveBall("prev-2", 5, 1, 1, 5, "C. Asalanka", "M. Starc", 0, true, "BOWLED", "0.5: WICKET! Starc knocks back off stump!"),
      makeArchiveBall("prev-2", 6, 1, 1, 6, "D. Shanaka", "P. Cummins", 1, false, null, "0.6: Single to finish the first innings."),
      makeArchiveBall("prev-2", 7, 2, 1, 1, "T. Head", "M. Pathirana", 6, false, null, "0.1: SIX! Head hooks Pathirana into the stands."),
      makeArchiveBall("prev-2", 8, 2, 1, 2, "T. Head", "M. Pathirana", 4, false, null, "0.2: FOUR! Head slashes through cover."),
      makeArchiveBall("prev-2", 9, 2, 1, 3, "M. Marsh", "W. Hasaranga", 4, false, null, "0.3: Marsh sweeps Hasaranga for four to seal the chase."),
    ],
    summaries: [
      {
        innings: 1,
        summary: "Sri Lanka reached 13/2 behind C. Asalanka's six while M. Starc picked up two scalps.",
        highlights: [
          "M. Starc removed K. Mendis and C. Asalanka early.",
          "C. Asalanka struck a clean maximum down the ground.",
          "Australia kept Sri Lanka under tight control.",
        ],
        createdAt: "2026-12-24T15:00:00.000Z",
      },
      {
        innings: 2,
        summary: "Australia chased down the target clinically led by T. Head.",
        highlights: [
          "T. Head smashed a six and a four off the first two deliveries.",
          "M. Marsh finished the chase in style.",
          "Australia won by 6 wickets.",
        ],
        createdAt: "2026-12-24T16:30:00.000Z",
      },
    ],
  },
];

export function listArchivePreviewSummaries(): Array<{
  match: MatchSummaryDTO;
  resultText: string;
}> {
  return ARCHIVE_DEFS.map((def, idx) => {
    const summary = buildMatchSummary(
      {
        id: def.id,
        title: def.title,
        teamA: def.teamA,
        teamB: def.teamB,
        status: "COMPLETED",
        currentInnings: 2,
        maxOvers: 20,
        targetScore:
          def.balls
            .filter((b) => b.innings === 1)
            .reduce((s, b) => s + b.runs, 0) + 1,
      },
      def.balls
    );
    summary.completedAt =
      idx === 0 ? "2026-12-25T17:30:00.000Z" : "2026-12-24T16:30:00.000Z";
    return {
      match: summary,
      resultText: def.resultText,
    };
  });
}

export function getArchivePreviewDetail(matchId: string): {
  match: MatchSummaryDTO;
  balls: BallRecord[];
  chatMessages: [];
  summaries: InningsSummaryDTO[];
  totalBalls: number;
  hasMoreBalls: boolean;
  hasMoreChat: boolean;
} | null {
  const def = ARCHIVE_DEFS.find((d) => d.id === matchId);
  if (!def) return null;

  const summary = buildMatchSummary(
    {
      id: def.id,
      title: def.title,
      teamA: def.teamA,
      teamB: def.teamB,
      status: "COMPLETED",
      currentInnings: 2,
      maxOvers: 20,
      targetScore:
        def.balls
          .filter((b) => b.innings === 1)
          .reduce((s, b) => s + b.runs, 0) + 1,
    },
    def.balls
  );

  return {
    match: summary,
    balls: def.balls,
    chatMessages: [],
    summaries: def.summaries,
    totalBalls: def.balls.length,
    hasMoreBalls: false,
    hasMoreChat: false,
  };
}
