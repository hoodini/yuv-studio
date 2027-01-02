# Why the ready animations look as they do

The rules the five looks in `shared/looks/` follow. Read this before changing one or adding one.

## What makes an animation look generic

A rounded card, a purple-blue gradient, a glow, and everything fading in softly in the same way. One template then serves every subject, so none of it says anything. None of our looks may use a rounded card, a gradient as decoration, a glow, particles, or a bouncing entrance.

## What we do instead

1. **A material, not a style.** Each look is a thing that exists: a poster, cut paper, solid blocks, a broadcast board, chalk and marker. How it moves comes from what it is: paper moves on twos and lands with a shadow, blocks have weight and roll, a marker is drawn along its own line.
2. **The type is the picture.** Words are as large as the place allows. Contrast of scale, one word in colour.
3. **One idea at a time.** What counts is seen first; the rest waits.
4. **Nothing just appears.** It is wiped, unrolled, rolled, torn or drawn, and it leaves in its own way.
5. **Flat colour,** two or three in a look. The user's brand colour replaces the main one.
6. **Motion blur where things move fast** (giant, blocks, sport): real sub-frames, not a filter. Paper and hand have none, as in the originals.
7. **On the word.** The automatic edit starts it when the thing is said.

| Look | Material | Moves | Good for |
|---|---|---|---|
| `giant` | Bare poster type | Hard cuts of colour, type that grows out of a line | Titles, one number, behind the speaker |
| `paper` | Torn paper, newsprint, marker | On twos, lands and settles | Stories, history, calm subjects |
| `blocks` | Solid 3D blocks | Roll and stack, with weight | Numbers, products |
| `sport` | Slanted broadcast boards | Fast wipes at one angle | Comparisons, results |
| `hand` | Marker drawn on the frame | Drawn along the stroke, slightly alive | Explaining, teaching, humour |

## One look per video

Several looks in one video feel like several programmes. The automatic edit uses one; do the same by hand. The fact that matters (the result of a comparison, the number) is the largest thing after the title, and only one line of a quote is marked.

## Build to the point

An animation is not only an entrance. Something has to happen on the word or number that matters, last and alone: the longest bar, the mark on the new fact, the last tick. No half-way numbers in a chart, they read as a false ranking; and no second of nothing between the entrance and the point.

## Hebrew

Hebrew runs right to left, including charts, lists and the order things arrive in. Behind the speaker the head only touches the last row: the foot of a letter is what tells נ from ר.

## Checking a change

Look at frames over real footage, tall and wide, in Hebrew and in English, at the start, the middle and the exit. `npm run test:anim` checks the rest.
