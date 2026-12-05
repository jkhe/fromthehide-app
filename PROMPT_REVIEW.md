# Prompt review

Nothing in `public/decks/core.json` has been changed. Every prompt was moved
there verbatim from the old `index.html`, and an automated test
(`tests/unit.test.mjs`) checks that each text still appears in the original
file. This document only flags things for you to decide on.

IDs: `core-c001` to `core-c164` are CONTAINERS, `core-a001` to `core-a094` are
ATTENTIONS, and `core-l01` to `core-l06` are LENS_CONTAINERS. Below, the
`core-` prefix is dropped (so `c057` means `core-c057`).

These are judgement calls written with a paying user in mind: someone who
will take a prompt literally and doesn't know the practice behind it.

---

## 1. Prompts that ask you to catch an internal state or feeling rather than do something

These work for you, but a stranger may not know what action to take. Each
one could keep its tone and still say what to *do*.

| ID | Prompt | Why it's flagged |
|---|---|---|
| c046 | You are not hunting. You are waiting | Describes a state of mind, not an action. |
| c048 | The image exists already. You are finding it, not making it | A belief to hold, with no action. |
| c049 | Do less than you want to. See what's left when you stop reaching | Depends on noticing your own wanting. |
| c050 | Let your hands be slower than your eyes today | Felt rather than checkable. |
| c052 | Stop the second you think "that's the one" | Triggered by a thought, not by anything in the street. |
| c072 | You are moving faster than everything interesting. Slow down until something catches you | "Until something catches you" is a feeling. |
| c118 | Don't decide this is worth it before you've stayed long enough to know | An internal judgement with no measure. |
| c120 | Let something be uninteresting for as long as it wants to be | No action or end point. |
| c123 | Give this place the attention you'd give somewhere impressive | An attitude. |
| c043 | Choose restraint over inclusion. One relationship, not three | A principle; c040 says the same thing as an action. |
| c154 | Don't test four positions today. Trust the first one and see what it gives you | "Trust" is the instruction. |
| c032 | The grey around you is amplifying something. What? | A question with nothing to do. |
| l04 | Whichever lens feels wrong today, use that one. | The choice depends on a feeling. |
| l05 | Switch lenses only if you regret the last frame. | Triggered by regret. |
| l06 | Carry the one you're least confident with. Use only that. | Depends on self-assessment (fine for you; vague for others). |
| a020 | What a place remembers better than you do. | Asks you to compare against your own memory. |
| a042 | What sound this would make. | An imagined sense, not something to see. |
| a062 | The colour before you name it. | A moment inside your head. |
| a073 | What ten minutes of nothing turns into. | An experience over time. |
| a094 | Whether this position is actually the best one, or just the first one. | A self-judgement. |

## 2. Prompts that use an arbitrary number

The numbers give the prompts their bite, but a paying user may read them as
rules, or wonder why that number. Worth deciding whether each is a rule or a
rough guide.

| ID | Prompt | Number |
|---|---|---|
| c058 | Don't raise the camera until you've been ignored by three people | three people |
| c081 | No shot before the fifth minute of standing still | five minutes |
| c083 | Nothing in the first ten minutes, whatever you see | ten minutes |
| c084 | Give five minutes to a place where nothing is obviously happening | five minutes |
| c092 | You cannot get closer than ten paces today | ten paces |
| c098 | Stay in sight of one doorway for ten minutes | ten minutes |
| c100 | Stay within five minutes of one bench, bin, or post | five minutes. **Also:** a time used as a distance. Five minutes' walk? |
| c114 | Do nothing with the camera until you've written three things down | three things |
| c115 | Let the ordinary stay ordinary for the first ten minutes. Don't look for the exception yet | ten minutes |
| c121 | Notice three ordinary things before you let yourself notice one unusual one | three things |
| c124 | Shoot the same subject from three different distances before you leave | three distances |
| c127 | Move ten paces and shoot the same thing again | ten paces |
| c137 | Give a fixed thing five minutes of you moving around it | five minutes |
| c143 | Find where moving two steps changes everything, and where it changes nothing | two steps |
| c154 | Don't test four positions today. Trust the first one and see what it gives you | four positions |
| c159 | Work this exact spot from at least three different positions before moving on | three positions |
| c141 | Find a position where two or three things in the frame carry equal weight, not one obvious subject | two or three |
| a073 | What ten minutes of nothing turns into. | ten minutes |

Ten minutes appears four times (c083, c098, c115, a073) and five minutes four
times (c081, c084, c100, c137). If they stay, a single convention would read
as deliberate.

## 3. Near-duplicates, and prompts that duplicate GO BACK

### Duplicates of the GO BACK feature

GO BACK already sends you back to a logged place once a week with the line
"Shoot it differently than last time."

| ID | Prompt |
|---|---|
| c076 | Return to somewhere you've already photographed. See it as if for the first time |
| c085 | Come back to the same spot and notice what's different only because you already know what's usually there |
| c086 | Find what only shows itself after you've been back more than once |
| c119 | Return to somewhere you've already written about. Add to it, don't repeat it |
| c018 | Find a repeated passage and shoot it differently each time you pass through it today (same wording as the GO BACK line, within one day) |
| c077 | Find a place that is the same every day and catch it being different (implies repeat visits) |

### Near-duplicate groups

Strongest first. Within each group the prompts say nearly the same thing.

| Group | IDs | Shared idea |
|---|---|---|
| Circle it | c125, c132, c137 | Walk around the subject before committing. |
| Several positions | c135, c159, c124 | Work one spot from several positions or distances. |
| Near and far extremes | c142, c146, c129, c126 | Shoot it from two opposite positions or distances. |
| Flattening by stepping back | c131, c138, c139, c140 | Step back until near and far merge. |
| Ordinary subject, serious frame | c039, c069, c070, c068 | Give an unremarkable thing the whole frame. |
| One relationship only | c040, c043, c042 (and attentions a026, a027, a028) | Cut to a single colour relationship. |
| Stay with one thing | c044, c066, c067 | Stay on one subject longer than is comfortable. |
| Wait before shooting | c081, c083, c115 | No shot for the first few minutes. |
| Write before shooting | c114, c116, c122 | Write things down before using the camera. |
| Ordinary first | c115, c121, c120 | Notice the ordinary before the unusual. |
| Stay put | c098, c100, c107 | Hold one position for a set time. |
| Set a trap | c047, c157, c158 (and a093) | Choose the stage, then wait for someone to use it. |
| Hand ahead of face | c054, c055, a033 | The hand knows before the face. a033 is c054 as an attention. |
| Behind you | c102, c071, c151 | Turn round: the better thing is behind you. |
| Reflection over object | c005, c064 | Favour the reflection over what it reflects. |
| Screen light on things | c020, c022, c023, a012 | The light a screen throws on its surroundings. |
| Last light | c106, a060, a057, a056 | The last surface the day's light touches. |
| Shadow as subject | c103, a055, a058 | The shadow, not what casts it. |
| Fading colour | c113, a064 | A colour that has faded. |
| Apart but close | c001, c012, a003, a004 | Two things that nearly touch. |
| Merging | c139, a085, a083 | Two things stop being separate. |
| The unchosen angle | c133, c150, a076 | The position nobody else would choose. |
| Only from here | a044, a088, a047, a080 | The version visible only from this spot. |
| Later position | a079, a081 | What working it gave you that arriving didn't. |
| Stepping back | a043, a084 | What changed or was lost by moving back. |
| Mistaken identity | a034, a035 | Pretending to be / mistaken for something else. |
| Ordinariness | a036, a069, a072, a070, a068 | The unremarkable, held steady. |
| Repeats | a038, a008 | What repeats. |
| Worn surfaces | a016, a019, c027, c029 | Wear from use. |
| A body's trace | c025, c026, c028 | Where someone has been. |

### Prompts that contradict each other (not duplicates; flagged in case it matters)

- c134 "Try every lens you're carrying on the same subject before moving on"
  against l01 "One lens. No swapping, whatever happens." They can't appear
  together (one container per draw), but they pull opposite ways in the same deck.
- c154 "Don't test four positions today. Trust the first one" against the
  whole `work` axis. This looks like a deliberate counterweight.

## 4. Stranger risk or privacy

These are prompts that could put a stranger at risk, or intrude on a
stranger's privacy, if a paying user took them literally.

| ID | Prompt | Risk |
|---|---|---|
| c057 | Catch the exact second a private moment becomes public | Directly asks for a private moment of a stranger. The strongest flag. |
| c017 | Let one object stand between you and the subject for the whole session | If the "subject" is a person, this is covertly watching one person for a whole session. |
| c067 | Choose one subject and refuse every other one today | If the subject is a person, this reads as following them all day. |
| c078 | Match your pace to somebody else's before you shoot | Walking in step with a stranger can feel like being followed. |
| c080 | Let a stranger's decision redirect you once | Could be read as following a stranger. |
| c066 | Stay with one thing for longer than feels reasonable | Uncomfortable if the "thing" is a person. |
| c098 | Stay in sight of one doorway for ten minutes | Watching a doorway (a home, a school) for ten minutes can look like surveillance. |
| c007 | A window can show you two rooms at once if you stand in the third | Can mean photographing into people's homes. |
| c019 | Find a screen nobody's looking at and photograph what it's actually showing | Could capture a stranger's phone or laptop screen (messages, banking). |
| c021 | Photograph a display through glass, not the display itself | Fine for shop windows; flag only if "through glass" means a private window. |
| c056 | Find where a body is negotiating with an object that won't cooperate | Can mean photographing someone struggling (a buggy on stairs, a wheelchair at a door). A dignity question. |
| c055 | What is someone's hand doing that their face isn't matching? | Close watching of one stranger's face and hands. Mild. |
| c051 | Choose the subject before you cross toward it | Deliberately approaching a chosen stranger. Mild. |
| c079 | Stay within arm's reach of something moving fast | Physical risk to you and to others (traffic, cyclists, crowds). |

Your own safety, not strangers' (a minor note): c104 "Shoot into the light.
Wait". Looking at the sun through an optical viewfinder (the Leica R lenses
are SLR lenses) can damage your eyes. c071 "Only shoot what's behind you" and
c130 "Cross the street…" mean moving without looking where you're going.

## 5. Axis balance

Containers and attentions per axis, and container pace. An ATTENTION is
always drawn from the same axis as its CONTAINER, so an axis with few
attentions repeats them often.

| Axis | Containers | any | reactive | slow | Attentions | Containers per attention |
|---|---|---|---|---|---|---|
| veil | 24 | 18 | 2 | 4 | 13 | 1.8 |
| trace | 6 | 6 | 0 | 0 | 7 | 0.9 |
| optical | 15 | 13 | 0 | 2 | 8 | 1.9 |
| gesture | 15 | 5 | 7 | 3 | 5 | 3.0 |
| seeing | 11 | 10 | 1 | 0 | 4 | 2.8 |
| rhythm | 15 | 6 | 3 | 6 | 3 | **5.0** |
| distance | 6 | 5 | 0 | 1 | 7 | 0.9 |
| space | 8 | 5 | 0 | 3 | 7 | 1.1 |
| light | 7 | 6 | 0 | 1 | 7 | 1.0 |
| shade | 6 | 6 | 0 | 0 | 6 | 1.0 |
| dwell | 10 | 0 | 0 | **10** | 7 | 1.4 |
| work | **31** | 31 | 0 | 0 | 15 | 2.1 |
| technique | 10 | 3 | 0 | 7 | 5 | 2.0 |
| **total** | **164** | **114** | **13** | **37** | **94** | 1.7 |

Plus 6 lens containers (no axis; paired with any attention, and only drawn
when two or more lenses are out).

What stands out:

- **rhythm** has 15 containers but only 3 attentions (a038, a039, a040), so
  each of those three appears about three times as often as an average
  attention. The five-item cooldown can't separate them because there are
  fewer than five.
- **seeing** (4 attentions) and **gesture** (5) are also thin on attentions.
- **work** is 31 of 164 containers (19%), so roughly one draw in five is a
  "work the scene" prompt.
- **trace**, **distance**, **light** and **shade** have about as many attentions as
  containers, so their attentions come up rarely (about 0.5–0.6% each per draw).
- **Pace:** only 13 containers are reactive against 37 slow. With only
  reactive lenses out, the pool is 127 prompts and just 13 are reactive-specific.
  With only slow lenses out, it's 151. **dwell** is entirely slow, so it never
  appears on a reactive-only day. **trace**, **shade** and **work** have no pace-specific prompts.

### Axis fit (possible mis-filed prompts)

- c160 "Find a frame within a frame, then find something to partly obscure
  it further" is filed under technique but reads as veil.
- c159 (technique) is the same idea as c135 (work).
- c157 and c158 (technique) are about waiting for a gesture; they read as gesture.
- a093 "The gesture this place keeps producing." (technique) reads as gesture.
- c136 "Find where the light changes the scene, not just where you stand"
  (work) reads as light.
- c031 "Find two colours at the same brightness. Watch what happens to the
  edge between them" is the COLOUR tab's new SHIMMER mode as a street prompt.
  That's a good link rather than a problem.

## 6. COLOUR data

- **Lilac and Mauve are both #C8A2C8** (Purple family). They are identical on
  screen and in every pairing mode. Not changed, as asked.
- The family label "Gray" is now "Grey" (the only data change in this rebuild).
