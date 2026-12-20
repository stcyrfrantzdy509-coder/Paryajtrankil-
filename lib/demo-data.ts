export type Match = {
  id: string;
  league: string;
  kickoff: string;
  home: string;
  away: string;
  status: "LIVE" | "À VENIR";
  minute?: string;
  odds: [string, string, string];
  selectionIds: [string, string, string];
};

export const competitions = [
  "Tous", "Premier League", "La Liga", "Ligue des champions", "Ligue 1",
  "Serie A", "Bundesliga", "Ligue haïtienne",
];

// Fixtures and odds are fictitious and exist only for the demo environment.
export const demoMatches: Match[] = [
  {
    id: "m1", league: "Premier League", kickoff: "Aujourd'hui · 20:00",
    home: "Manchester City", away: "Arsenal", status: "LIVE", minute: "67'",
    odds: ["2.05", "3.20", "3.45"],
    selectionIds: [
      "40000000-0000-4000-8000-000000000001",
      "40000000-0000-4000-8000-000000000002",
      "40000000-0000-4000-8000-000000000003",
    ],
  },
  {
    id: "m2", league: "La Liga", kickoff: "Aujourd'hui · 21:00",
    home: "Real Madrid", away: "Barcelona", status: "À VENIR",
    odds: ["2.10", "3.55", "2.90"],
    selectionIds: [
      "40000000-0000-4000-8000-000000000004",
      "40000000-0000-4000-8000-000000000005",
      "40000000-0000-4000-8000-000000000006",
    ],
  },
  {
    id: "m3", league: "Ligue des champions", kickoff: "Demain · 18:45",
    home: "PSG", away: "Bayern Munich", status: "À VENIR",
    odds: ["2.65", "3.40", "2.35"],
    selectionIds: [
      "40000000-0000-4000-8000-000000000007",
      "40000000-0000-4000-8000-000000000008",
      "40000000-0000-4000-8000-000000000009",
    ],
  },
  {
    id: "m4", league: "Ligue haïtienne", kickoff: "Demain · 16:00",
    home: "Violette AC", away: "Cavaly AS", status: "À VENIR",
    odds: ["1.95", "3.00", "3.80"],
    selectionIds: [
      "40000000-0000-4000-8000-000000000010",
      "40000000-0000-4000-8000-000000000011",
      "40000000-0000-4000-8000-000000000012",
    ],
  },
];
