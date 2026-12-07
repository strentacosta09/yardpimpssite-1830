# Yard Pimps Golf League — Design

**Mood:** a black-tie scoreboard. Near-black, white type, hairline rules, lots of negative space. Big numbers carry the page.

## Color
| Token | Value | Use |
|---|---|---|
| `--bg` | `#0B0B0D` | page background |
| `--ink` | `#FFFFFF` | primary text |
| `--dim` | `rgba(255,255,255,.55)` | secondary text, labels |
| `--rule` | `rgba(255,255,255,.12)` | 1px hairlines, borders |
| `--panel` | `#121216` | raised surfaces (inputs, sheets) |
| `--red` | `#E5342B` | errors, card differences, destructive actions |
| `--blue` | `#2B5BFF` | reserved (unused) |
| `--live` | `#22C55E` | LIVE dot only |
| `--gold` | `#D4AF37` | reigning champion rule only |

Match sides are not colour-coded: the winner reads in white, the loser in dim. Red is only for errors, card differences and destructive actions.

## Type
- **Outfit** (600–800): headings, big numbers (week numbers, scores, points). Tabular numerals.
- **EB Garamond** (400/500 italic ok): player and team names.
- **Labels:** Outfit 600, 10–11px, uppercase, letter-spacing .22em, `--dim`.

## Layout
- Phone first. Max width 1100px, 20px gutters on mobile.
- Boxed top nav: hairline-bordered bar, small logo mark left, links in label style.
- Sections separated by hairlines, not cards. Square corners (radius 0–2px).
- Big number + small caps label pairs (`12 / WEEK`).
- Hero: the logo as a large faded watermark (opacity ~.06) behind the headline.

## Motion
- One staggered fade-up per page (Motion, 40–60ms stagger, 400ms ease-out).
- Short number tick when a live score changes. Nothing else animates.

## Contrast
High contrast for sunlight: all interactive targets ≥ 44px, score entry buttons ≥ 56px.

## Printed scorecards
- US Letter portrait, one matchup per sheet. Keep the complete card on the upper 5½-inch half with clearance above the horizontal fold; leave the lower half blank. Match the supplied paper card's compact nine-hole grid: par and stroke index, two team blocks, spot row, initials, and bonus/total points. Keep the grid high-contrast and readable in grayscale; screen navigation stays off paper.
- The printed spot-strokes row always leaves all nine holes blank. A bottom-left to top-right diagonal divides each hole; mark the upper triangle for the team printed above and the lower triangle for the team below.
- Admin Side Bets uses the existing dark scoreboard style: season selector, paid count, and a compact roster checklist. One paid status records the full Skins + Low Team buy-in.
