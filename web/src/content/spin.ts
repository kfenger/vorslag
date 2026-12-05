import type { Lang } from '../game/types';

/**
 * Spin the bottle: a party / bar task for the one the bottle points at.
 * `pen` is what you drink if you won't do it: sips, a shot, or finish your glass.
 * {p} = the chosen player, {s} = the one who spun.
 */
export interface SpinTask {
  text: string;
  pen: number | 'shot' | 'chug';
}

const t = (text: string, pen: SpinTask['pen']): SpinTask => ({ text, pen });

const EN: SpinTask[] = [
  t('Take a shot together with {s}.', 4),
  t('Toast with {s} and drink together, arms linked.', 3),
  t('Pick a drinking buddy. Every time you drink for the rest of the game, they drink too.', 3),
  t('{s} is your drinking buddy until your next spin — you drink whenever they do.', 'shot'),
  t('Choose two people who take a shot together.', 3),
  t('Give a 20-second toast for {s} — then everyone drinks to it.', 3),
  t('Everyone drinks 2 sips. You decide when they can stop.', 2),
  t('Hand out 4 sips however you like.', 'shot'),
  t('Shot round! You and everyone wearing black take a shot.', 'shot'),
  t('Rock, paper, scissors against {s}. The loser takes a shot.', 'shot'),
  t('Finish your drink — then you get to pick who gets the next round.', 'shot'),
  t('Take a shot of {s}’s choice.', 'shot'),
  t('Take 2 sips, then hand out 3 sips to whoever you want.', 'shot'),
  t('Waterfall: you start drinking, everyone follows, nobody stops before you.', 'shot'),
  t('Sing the chorus of a song everyone knows — the whole table must join in.', 3),
  t('Tell your most embarrassing story from a night out.', 'shot'),
  t('Swap drinks with {s} for the next round.', 3),
  t('Let {s} choose what you drink your next sip from.', 3),
  t('Name 5 beer brands in 10 seconds. Fail = 3 sips.', 3),
  t('Make up a toast that everyone has to drink to.', 2),
  t('Show the last photo in your camera roll to everyone.', 'shot'),
  t('Point at who will be the drunkest tonight — you take a shot together.', 4),
  t('Dance for 15 seconds to a song {s} chooses.', 3),
  t('Do an impression of someone at the table. Nobody guesses = 2 sips.', 3),
  t('Get the next round for {s} (or pour it).', 4),
  t('Drink 2 sips with your eyes locked on {s} — first to laugh drinks 2 more.', 2),
  t('Say something nice about everyone at the table.', 2),
  t('You’re the Thumb Master: put your thumb on the table any time — last to copy takes a shot.', 2),
  t('Everyone who’s single drinks 2 sips with you. Toast!', 2),
  t('Down a glass of water. Hydration counts!', 2),
];

const NO: SpinTask[] = [
  t('Ta en shot sammen med {s}.', 4),
  t('Skål med {s} og drikk sammen med armene i kors.', 3),
  t('Velg en drikkebuddy. Hver gang du drikker resten av spillet, drikker de også.', 3),
  t('{s} er drikkebuddyen din til neste gang du spinner — du drikker hver gang de gjør det.', 'shot'),
  t('Velg to personer som tar en shot sammen.', 3),
  t('Hold en skåltale på 20 sekunder for {s} — så drikker alle på den.', 3),
  t('Alle drikker 2 slurker. Du bestemmer når de får stoppe.', 2),
  t('Del ut 4 slurker akkurat som du vil.', 'shot'),
  t('Shotrunde! Du og alle som har på seg noe svart, tar en shot.', 'shot'),
  t('Stein, saks, papir mot {s}. Taperen tar en shot.', 'shot'),
  t('Tøm glasset — så får du velge hvem som henter neste runde.', 'shot'),
  t('Ta en shot som {s} velger.', 'shot'),
  t('Ta 2 slurker, og del så ut 3 slurker til hvem du vil.', 'shot'),
  t('Fossefall: du begynner å drikke, alle følger etter, ingen stopper før deg.', 'shot'),
  t('Syng refrenget på en sang alle kan — hele bordet må synge med.', 3),
  t('Fortell den flaueste historien din fra byen.', 'shot'),
  t('Bytt drikke med {s} neste runde.', 3),
  t('La {s} velge hva du skal drikke neste slurk av.', 3),
  t('Nevn 5 ølmerker på 10 sekunder. Klarer du det ikke = 3 slurker.', 3),
  t('Finn på en skål som alle må drikke på.', 2),
  t('Vis det siste bildet i kamerarullen til alle.', 'shot'),
  t('Pek på den som blir fullest i kveld — dere tar en shot sammen.', 4),
  t('Dans i 15 sekunder til en sang {s} velger.', 3),
  t('Imiter noen rundt bordet. Gjetter ingen hvem = 2 slurker.', 3),
  t('Hent (eller skjenk) neste runde til {s}.', 4),
  t('Drikk 2 slurker mens du ser {s} i øynene — den som ler først, tar 2 til.', 2),
  t('Si noe hyggelig om alle rundt bordet.', 2),
  t('Du er tommelmester: legg tommelen på bordet når du vil — den siste som følger, tar en shot.', 2),
  t('Alle som er singel, skåler og drikker 2 slurker med deg.', 2),
  t('Drikk et glass vann. Hydrering teller!', 2),
];

export const SPIN_TASKS: Record<Lang, SpinTask[]> = { en: EN, no: NO };
