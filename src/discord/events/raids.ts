// Raids a bounty can name. Shared by the bounty kind (kinds/bounty.ts) and the
// competition bounty roll (competition/bounty.ts).

export interface Raid {
  name: string;
  /** WOM boss keys for this raid and its variants — kept out of the boss pool. */
  womKeys: string[];
}

export const RAIDS: Raid[] = [
  {
    name: "Chambers of Xeric",
    womKeys: ["chambers_of_xeric", "chambers_of_xeric_challenge_mode"],
  },
  {
    name: "Theatre of Blood",
    womKeys: ["theatre_of_blood", "theatre_of_blood_hard_mode"],
  },
  {
    name: "Tombs of Amascut",
    womKeys: ["tombs_of_amascut", "tombs_of_amascut_expert"],
  },
  { name: "The Fractured Archive", womKeys: ["the_fractured_archive"] },
];
