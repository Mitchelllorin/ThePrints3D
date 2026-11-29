# Parallam PSL 2.2E

Bench runs in the app's model, on the maker's own figures (Canadian edition — NBC / CSA O86 specified strengths.). Not users, not user runs.
Generated 2026-11-29 from commit `3a99be7`. Source: [Trus Joist Beam, Header, and Column Specifier's Guide (W. Canada), TJ-9505 (April 2023)](https://www.weyerhaeuser.com/application/files/8416/8488/0366/TJ-9505.pdf).

## Sim vs the maker

Factored resistance on the section: Mr 80,445 ft-lb, Vr 21,546 lb (φ 0.9 · KD 1 · KH 1 · KS 1 · KT 1 · KL 1 · depth ×0.9503).

Weyerhaeuser TJ-9505 (Canada), page 4, factored resistance, 3-1/2 × 19 Parallam PSL 2.2E: Mr 80,445 ft-lb, Vr 21,545 lb.
Difference: Mr +0%, Vr +0%.

## The ordinary floor: 4 ft tributary, 40 psf live, 15 psf dead

| Span | Carries the job | Over L/360 from | Factored resistance at | Limit |
| ---: | :---: | ---: | ---: | --- |
| 6 ft | yes | — | holds to 4× | — |
| 7 ft | yes | — | holds to 4× | — |
| 8 ft | yes | — | holds to 4× | — |
| 9 ft | yes | — | holds to 4× | — |
| 10 ft | yes | — | holds to 4× | — |
| 11 ft | yes | — | holds to 4× | — |
| 12 ft | yes | — | holds to 4× | — |
| 13 ft | yes | — | holds to 4× | — |
| 14 ft | yes | — | holds to 4× | — |
| 15 ft | yes | — | holds to 4× | — |
| 16 ft | yes | — | holds to 4× | — |
| 17 ft | yes | — | holds to 4× | — |
| 18 ft | yes | — | holds to 4× | — |
| 19 ft | yes | — | holds to 4× | — |
| 20 ft | yes | 3.75× | holds to 4× | — |
| 21 ft | yes | 3.25× | holds to 4× | — |
| 22 ft | yes | 2.80× | holds to 4× | — |
| 23 ft | yes | 2.45× | 3.90× | Bending rupture at midspan |
| 24 ft | yes | 2.15× | 3.55× | Bending rupture at midspan |
| 25 ft | yes | 1.90× | 3.30× | Bending rupture at midspan |
| 26 ft | yes | 1.70× | 3.05× | Bending rupture at midspan |
| 27 ft | yes | 1.55× | 2.85× | Bending rupture at midspan |
| 28 ft | yes | 1.40× | 2.65× | Bending rupture at midspan |
| 29 ft | yes | 1.25× | 2.45× | Bending rupture at midspan |
| 30 ft | yes | 1.10× | 2.30× | Bending rupture at midspan |
| 31 ft | yes | 1.00× | 2.15× | Bending rupture at midspan |
| 32 ft | yes | 0.95× | 2.00× | Bending rupture at midspan |

## Across every job

- 1080 runs: 462 reached factored resistance by 4×, 618 held.
- Shear governed 28, bending 434.
- Carries the job as entered (1.0×) in 1015 of 1080.
- Sags past L/360 at the job as entered in 192 of 1080.
- Longest span that carries the heaviest job (8 ft, 100 psf live, 20 psf dead): 21 ft.
