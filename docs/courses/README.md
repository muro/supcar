# SUPCAR course guide

Open **Track** on the home screen to pick a route and weather, then press **Done** and **Quick Play**. The host can also choose both in a lobby. A dashed branch in setup and a gold line on the minimap mark a shortcut.

Orange arrows mark acceleration pads. Each gives you at least a second of straight road after you leave it at full boost. On Iron Crossing and Drawbridge Gorge, stay on the main road at the fork to catch the pad.

| Iron Crossing GP | Drawbridge Gorge |
| --- | --- |
| [![A railway crosses the start straight and passes under the return road](amiga_circuit.jpg)](amiga_circuit.jpg) | [![A river passes through two openings in the circuit](drawbridge_gorge.jpg)](drawbridge_gorge.jpg) |
| **Orchard Crossroads** | **Spruce Pass** |
| [![Two loops meet on cobblestones between the orchards](crossroads_brawl.jpg)](crossroads_brawl.jpg) | [![Two icy hollows on the winding forest road](spruce_pass.jpg)](spruce_pass.jpg) |
| **Slag Foundry** | **Quarry Bowl** |
| [![A floodlit mill yard with tight turns in the west](slag_foundry.jpg)](slag_foundry.jpg) | [![A circular turning pad with four loading ramps](thunderdome_arena.jpg)](thunderdome_arena.jpg) |

## Iron Crossing GP

The start straight runs through a sawmill district. The track opens into a banked right turn with concrete on the inside. Watch for loose logs by the firs and timber stacks. The road narrows on the way back to the railway.

- **Pine Mill level crossing** carries freight from the north edge. The first crossing is at road height, with sleepers between the rails. The timber loading ramp on the right lets a car with enough speed jump the train.
- **Kiln Road stone arch** carries the return road over the same line. Its cobbles get slippery in rain. Freight runs underneath and continues off the south edge.
- **Mill haul road** is a narrow gravel road for timber trucks. Branch right after the banked turn and rejoin before the arch. It cuts about 44% off the distance between those two points and misses the pickups on the outside loop.

## Drawbridge Gorge

The Porto runs from the south edge, past the villas and exposed rock, and out through the northern port. The east bank has a long asphalt bend leading to a gravel approach. Watch for fallen rocks.

- **Porto double-leaf bridge** carries the outward straight over the shipping channel. The steel deck lifts in two halves. If it opens, line up on the right for the timber ramp on the **old ferry slip**. A slow approach can leave you in the gap.
- **Shepherd’s Ford** is the shallow upstream crossing. Pick a line between the striped poles. Water over the stone bed slows the car, puts out fire and conducts an EMP.
- **Quarry road** is the cobbled route from the gravel approach back to the port. Take the right fork after the ford to bypass the western loop. It saves about 41% of that section. Brake before the wet cobbles.

![The shallow stone bed and depth poles at Shepherd’s Ford](ford.jpg)

Both service roads have breakable gates. Shoot a gate or carry enough speed to ram it. The heavy truck can plough through. Drive the branch forward to earn the bypassed checkpoint. The percentages compare the two paths between the fork and the merge, so they describe distance saved on that section only.

## Orchard Crossroads

Two asphalt loops of different sizes meet at a cobbled farm junction. Both diagonals use the same road level. Continue straight through each time and watch for traffic coming across your path. Olive rows and farmhouses frame the junction. The wooden crates at the road edge can damage the car.

## Spruce Pass

The plough leaves a firm strip through the fir forest, with deep drifts along both edges. Watch for cut timber. The blue boards give advance warning of two stretches of ice. Brake on the packed snow before turning in. Deep snow steals speed, while ice lets the car keep sliding sideways. The road stays frozen when the snowfall stops.

![A pair of ice warnings before the first frozen bend](ice.jpg)

## Slag Foundry

Follow the lamps through the steelworks. Concrete loading aprons lead to an asphalt service road and a pair of tight cobbled turns. The steel conveyor pushes the car sideways. Leave room for the swinging demolition ball and the slag pour. The sheds and coils mark the works perimeter. Loose scrap sits near the road edges.

## Quarry Bowl

A circular concrete pad gives the trucks room to turn. The four timber ramps belong to the loading yard. The outer strip is loose gravel, with limestone outcrops beyond the wall and discarded tyres inside. Sumo starts the whole field on this pad.

## Road feel and weather

| Surface | What changes |
| --- | --- |
| Asphalt and concrete | Fast steering response and the shortest braking distances. The banked concrete on Iron Crossing gives extra cornering grip. |
| Gravel and cobbles | Gravel lets the rear slide and takes speed out of the car. Cobbles are firmer when dry and slick in rain. |
| Timber and steel | Less grip under braking, especially in rain. |
| Ford | Water resists forward motion and reduces steering response. |
| Packed snow | Longer stops and slower steering than on wet asphalt. |
| Deep snow | Strong drag and weak acceleration on the shoulders. |
| Ice | The longest braking distance and the slowest recovery from a skid. |

**Sun** gives clear visibility. **Night** brings headlights and roadside lamps. **Rain** adds puddles and reduces tyre grip. **Snow** covers the roads and fills the shoulders. **Dynamic** brings snow showers to Spruce Pass, rain on the night shift at Slag Foundry, and passing rain showers elsewhere. The grip values in [surfaces.ts](../../shared/src/surfaces.ts) are arcade tuning values.

## Design references

- The [National Park Service road standards](https://highways.dot.gov/federal-lands/design/library/park-road-std.pdf#page=31) informed the transitions between straight sections and curves. The [road builder](../../shared/src/alignment.ts) fits circular arcs against both adjoining straights, checks for overlap and eases the change in steering.
- [Formula 1’s Suzuka guide](https://www.formula1.com/en/latest/article/circuit-guide-everything-you-need-to-know-about-the-suzuka-circuit.2BbgsRdkeux78UBGbmYiZV) informed the rhythm of linked bends. Orchard Crossroads deliberately keeps the crossing at ground level for combat.
- The [US Forest Service guide to low-water crossings](https://www.fs.usda.gov/eng/pubs/pdf/LowWaterCrossings/Hi_pdf/5_Chapter4.pdf#page=19) informed the straight approach and nearly perpendicular river crossing at Shepherd’s Ford.
- [WRC’s Rally Sweden guide](https://www.wrc.com/en/events/wrc-rally-sweden-2026/) informed the distinction between packed snow, ice and soft banks.
- [Jalopnik’s favourite fictional racetracks](https://www.jalopnik.com/our-favorite-fictional-racetracks-from-racing-games-1845843540/) informed three choices. Sega Rally’s Forest suggested distinct surfaces within a lap. Driveclub’s Glenmorgan suggested using a bridge as a landmark before a change of pace. National Forest in Need for Speed Hot Pursuit 2 suggested giving drivers a useful alternative route with its own risk.
