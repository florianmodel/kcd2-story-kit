import { z } from 'zod';

// Mod ids are constrained by KCD2. Short local ids keep generated Skald names readable.
export const modId = z.string().regex(/^[a-z][a-z_]{0,30}$/)
  .refine(id => !['con', 'nul', 'prn', 'aux', 'voices'].includes(id), 'Reserved name');
const id = z.string().regex(/^[a-z][a-z0-9]{0,23}$/);
const token = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/);
const line = z.string().trim().min(1).regex(/^[^\x00-\x1f\ufffe\uffff]+$/u, 'Use one line of printable text');
const reply = z.union([line, z.array(line.max(84)).min(1)]);
const count = z.number().int().nonnegative();
const unique = <T>(a: T[]) => new Set(a).size === a.length;

export const projectSchema = z.object({
  id: modId, name: line, author: line, description: line,
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  supports: z.array(z.string().regex(/^\d+\.\d+(?:\.\d+)?$/)).nonempty().refine(unique),
  languages: z.array(z.string().regex(/^[A-Z][a-z]+$/)).nonempty().refine(unique),
  namespace: z.string().regex(/^[a-z][a-z_]{0,34}$/),
  quests: z.array(id).nonempty().refine(unique, 'Duplicate quest id'),
  // Existing projects can keep their own world scripts and hand-wired level graph.
  externalActors: z.array(token).default([]),
  levelFile: token.optional(),
  ipc: z.boolean().default(false),
}).strict();
export type Project = z.infer<typeof projectSchema>;

const actor = z.object({
  did: z.string().regex(/^[a-z][a-z0-9_]*$/), name: line,
  guid: z.string().uuid().transform(g => g.toLowerCase()), place: id.optional(),
  levelResident: z.boolean().optional(),
  disableReputationDenial: z.boolean().optional(),
  talks: z.boolean().default(true), female: z.boolean().default(false),
  smallTalk: z.object({prompt:line,reply}).strict().optional(),
  enclosedRole: z.boolean().optional(),
  cls: count.default(1), archetype: count.optional(),
  faction: token.default('eventNPCs_civilians_friends'), preset: token.optional(),
  combat: z.number().finite().nonnegative().optional(), voiceGroup: token.optional(),
  skald: z.object({age: count, gender: z.union([z.literal(0), z.literal(1)]), voice: count, cat: line}).strict().optional(),
  voicePrefix: z.string().regex(/^[A-Za-z0-9]+$/).optional(),
  speech: z.object({
    sapi: line.optional(),
    openrouter: z.object({ model: line, voice: line, direction: line.regex(/^[^\[\]]+$/).optional() }).strict().optional(),
    external: line.optional(),
  }).strict().optional(),
  note: line.optional(),
}).strict().transform(a => ({
  ...a,
  archetype: a.archetype ?? (a.female ? 1 : 0),
  preset: a.preset ?? (a.female ? 'inventory_villager_female' : 'inventory_villager_male'),
  skald: a.skald ?? { age: 2, gender: a.female ? 1 : 0, voice: a.female ? 148 : 87, cat: 'generic christian' },
}));
export type Actor = z.infer<typeof actor>;
const choice = z.object({
  id, prompt: line, reply, next: z.union([id, z.literal('$end'), z.literal('$leave')]),
  completed: line.optional(),
  requires: z.object({step:id, choice:id}).strict().optional(),
  reward: z.enum(['01 Few beers', '02 Shoes', '04 Silver chalice']).optional(),
  check: z.enum(['persuade', 'intimidate']).optional(),
  checkDifficulty: z.enum(['AutoFail', 'RidiculouslyHard', 'ExtremelyHard', 'VeryHard', 'Hard',
    'Medium', 'Easy', 'VeryEasy', 'ExtremelyEasy', 'RidiculouslyEasy', 'AutoSuccess']).optional(),
  delivery: z.enum(['bread','food']).optional(),
  failure: reply.optional(),
  epilogue: z.object({actor: token, prompt: line, reply}).strict().optional(),
}).strict();
const coordinate = z.number().finite();
const quest = z.object({
  id, title: line, description: line,
  showQuestGiver: z.boolean().optional(),
  places: z.array(z.object({id, x: coordinate, y: coordinate, z: coordinate, yaw: coordinate.default(0), terrain: z.boolean().default(true)}).strict()),
  cast: z.array(actor).min(1),
  steps: z.array(z.object({
    id, actor: token, objective: line, log: line, prompt: line, reply, markerPlace: id.optional(), markerArea: token.optional(), markerActor: z.literal(true).optional(),
    questions: z.array(z.object({id, prompt:line, reply}).strict()).optional(),
    choices: z.array(choice).min(1),
  }).strict()).min(2),
}).strict();
export type Quest = z.infer<typeof quest>;
export type Step = Quest['steps'][number];
export type Choice = Step['choices'][number];

export function parseQuest(data: unknown): Quest {
  const q = quest.parse(data);
  const errors: string[] = [];
  const checkIds = (kind: string, ids: string[]) => {
    if (!unique(ids)) errors.push('Duplicate ' + kind);
  };
  checkIds('place id', q.places.map(p => p.id));
  checkIds('actor id', q.cast.map(c => c.did));
  checkIds('soul GUID', q.cast.map(c => c.guid));
  checkIds('step id', q.steps.map(s => s.id));
  for (const a of q.cast) {
    if ((a.smallTalk || a.enclosedRole || a.disableReputationDenial) && !a.talks) errors.push(a.did + ': silent speaker cannot have dialogue');
    if (a.levelResident && !a.place) errors.push(a.did + ': level resident needs a fallback place');
    if (a.place && !q.places.some(p => p.id === a.place)) errors.push(a.did + ': missing place ' + a.place);
    if (a.skald.gender !== Number(a.female)) errors.push(a.did + ': female and skald.gender disagree');
  }
  const speakers = new Set(q.cast.filter(c => c.talks).map(c => c.did));
  const steps = new Map(q.steps.map(s => [s.id, s]));
  for (const step of q.steps) {
    if ([step.markerPlace, step.markerArea, step.markerActor].filter(Boolean).length > 1) errors.push(step.id + ": choose one marker target");
    if (step.markerPlace && !q.places.some(p => p.id === step.markerPlace))
      errors.push(step.id + ': unknown marker place ' + step.markerPlace);
    if (!speakers.has(step.actor)) errors.push(step.id + ': unknown or silent speaker ' + step.actor);
    checkIds(step.id + ' choice id', step.choices.map(c => c.id));
    checkIds(step.id + ' question id', (step.questions ?? []).map(c => c.id));
    if (step.choices.every(c => c.check || c.next === '$leave')) errors.push(step.id + ': need a path after failing every skill check');
    if (step.choices.every(c => c.requires || c.check || c.delivery || c.next === '$leave'))
      errors.push(step.id + ': need an unconditional way forward');
    for (const c of step.choices) {
      const where = step.id + '/' + c.id + ': ';
      if (c.requires) {
        const source = steps.get(c.requires.step);
        const picked = source?.choices.find(x => x.id === c.requires!.choice);
        // Only objective outcomes persist. Require a real path from that outcome
        // to this dialogue, independent of any other optional unlocks.
        const visited = new Set<string>();
        function reaches(name: string): boolean {
          if (name === step.id) return true;
          if (visited.has(name)) return false;
          visited.add(name);
          return steps.get(name)?.choices.some(x => !x.requires && reaches(x.next)) ?? false;
        }
        if (!picked || source === q.steps[0] || !reaches(picked.next))
          errors.push(where + 'requires a reachable earlier objective choice');
      }
      if (c.check && c.delivery) errors.push(where + 'choose either a skill check or delivery');
      if (c.checkDifficulty && !c.check) errors.push(where + 'checkDifficulty requires a skill check');
      if (!!(c.check || c.delivery) !== !!c.failure) errors.push(where + 'failure required only for a check or delivery');
      if (c.next === '$leave') {
        if (c.check || c.delivery || c.reward || c.completed || c.epilogue)
          errors.push(where + '$leave only supports a prompt and reply');
      } else if (c.next === '$end') {
        if (step === q.steps[0]) errors.push(where + 'an introduction must start an objective');
        if (c.epilogue && !speakers.has(c.epilogue.actor)) errors.push(where + 'unknown epilogue speaker');
      } else {
        if (!steps.has(c.next)) errors.push(where + 'missing next step ' + c.next);
        if (c.epilogue) errors.push(where + 'epilogue needs $end');
      }
    }
  }
  // An acyclic graph of nonempty choices with resolved targets always terminates.
  const visiting = new Set<string>(), seen = new Set<string>();
  function visit(step: Step) {
    if (visiting.has(step.id)) errors.push('Cycle at ' + step.id);
    if (seen.has(step.id)) return;
    visiting.add(step.id);
    seen.add(step.id);
    for (const c of step.choices) {
      const next = steps.get(c.next);
      if (next) visit(next);
    }
    visiting.delete(step.id);
  }
  visit(q.steps[0]!);
  for (const step of q.steps) if (!seen.has(step.id)) errors.push('Unreachable step ' + step.id);
  if (errors.length) throw new Error(errors.join('\n'));
  return q;
}
