/** Course data from the league sheets (see plan.md course table). */
export interface NineDef {
  name: string;
  rating: number;
  slope: number;
  pars: number[];
  hcps: number[];
}
export interface CourseDef {
  name: string;
  tees: string;
  notes?: string;
  nines: NineDef[];
}

export const COURSES: CourseDef[] = [
  {
    name: "Twin Lakes",
    tees: "Gold",
    nines: [
      { name: "Estates", rating: 34.65, slope: 128, pars: [4, 3, 4, 4, 5, 3, 5, 4, 4], hcps: [2, 9, 1, 4, 7, 8, 6, 3, 5] },
      { name: "Links", rating: 35.65, slope: 128, pars: [4, 3, 4, 5, 3, 4, 3, 4, 5], hcps: [7, 1, 5, 6, 8, 2, 9, 4, 3] },
      { name: "Woods", rating: 35.65, slope: 128, pars: [5, 4, 4, 3, 4, 5, 4, 3, 4], hcps: [4, 9, 8, 5, 7, 1, 6, 3, 2] },
    ],
  },
  {
    name: "Black Heath",
    tees: "Middle",
    nines: [
      { name: "Front", rating: 34.65, slope: 119, pars: [4, 4, 3, 5, 4, 4, 3, 5, 3], hcps: [5, 6, 7, 1, 2, 3, 9, 8, 4] },
      { name: "Back", rating: 35.65, slope: 119, pars: [4, 5, 3, 4, 4, 3, 4, 5, 4], hcps: [7, 3, 4, 5, 8, 9, 1, 6, 2] },
    ],
  },
  {
    name: "Sycamore",
    tees: "Blue",
    notes: "Course rating 70.7. Sheets use 35.35 per nine and a 110.5 multiplier.",
    nines: [
      { name: "North", rating: 35.35, slope: 130, pars: [4, 4, 5, 3, 4, 4, 5, 3, 4], hcps: [5, 8, 2, 6, 7, 3, 1, 9, 4] },
      { name: "West", rating: 35.35, slope: 130, pars: [4, 3, 4, 3, 5, 4, 4, 4, 5], hcps: [2, 4, 3, 8, 5, 9, 7, 1, 6] },
      { name: "South", rating: 35.35, slope: 130, pars: [4, 3, 5, 4, 5, 4, 3, 4, 4], hcps: [1, 5, 2, 9, 3, 4, 7, 8, 6] },
    ],
  },
];

/** Course used by each full year in the sheets */
export const YEAR_COURSE: Record<number, string> = {
  2019: "Black Heath",
  2020: "Sycamore",
  2021: "Sycamore",
  2022: "Black Heath",
  2023: "Black Heath",
  2024: "Twin Lakes",
  2025: "Twin Lakes",
  2026: "Twin Lakes",
  2027: "Twin Lakes",
};
