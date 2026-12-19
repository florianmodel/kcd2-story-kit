import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Actor, Choice, Quest, Step } from './schema.ts';
import { speakerRoles } from './cast.ts';

// The saved Skald quest owns active topics and rewards. Lua handles placement.
export const xml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const lines = (rows: string[]) => rows.filter(Boolean).join('\n');
const tag = (name: string, attrs: string, ...rows: string[]) => {
  const open = attrs ? name + ' ' + attrs : name;
  const body = lines(rows);
  return body ? `<${open}>\n${body.replace(/^/gm, '  ')}\n</${name}>` : `<${open} />`;
};
export const wrap = (body: string) => '<?xml version="1.0" encoding="utf-8"?>\n' +
  tag('Database', 'xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" Name="brambora"',
    tag('Skald', '', body)) + '\n';
const named = (name: string) => `Name="${name}"`;
const edge = (from: string, to: string) => tag('Edge', `From="${from}" To="${to}"`);
function descriptor(kind: NonNullable<Choice['delivery']>) {
  const fn = (name:string, method:string, ...args:string[]) => tag('Function',
    named(name) + ' MethodName="wh::entitymodule::'+method+'" DeclaringType="wh::entitymodule"', ...args);
  const arg = (key:string,value:string) => tag('Constant', named(key)+' Value="'+value+'"');
  if (kind === 'bread') return fn('requested','CreateItemClassDescriptor',
    arg('ItemClass','86e4ff24-88db-4024-abe6-46545fa0fbd1'),arg('Amount','1'));
  // jidlo_pro_hynka excludes potions, drinks and bowels. Allow raw food at a cooking fire.
  const exclude = ['1','3','5'];
  return lines([...exclude.map(t=>fn('exclude'+t,'CreateItemCategoryDescriptor',
    arg('Category','Food'),arg('Type',t),arg('NegateType','true'),arg('Amount','1'))),
    fn('requested','CreateIntersectionItemDescriptor',
      ...exclude.map((t,i)=>edge('exclude'+t+'.ItemDescriptor','ABC'.charAt(i))))]);
}
const port = (name: string, direction: 'In' | 'Out', type: string) =>
  tag('Port', `${named(name)} Direction="${direction}" Type="${type}"`);
const event = (s: Step, c: Choice) => `pick_${s.id}_${c.id}`;
const stage = (s: Step) => 'stage_' + s.id;
const ended = (s: Step, c: Choice) => `ended_${s.id}_${c.id}`;
const trigger = (...names: string[]) => tag('Triggers', '', ...names.map(n => tag('Port', named(n))));
const decision = (name: string, seq: string[], attrs = '') =>
  tag('Decision', named(name) + attrs, tag('Sequences', '', ...seq));

export type VoiceLine = { id: string; actor: string; text: string; namespace: string; abbreviation?: string; speech?: Actor['speech'] };
// Skald voice.xml abbreviations used by the default male and female class presets.
const defaultVoice = new Map([[87,'cduk'], [148,'bmcf']]);
export function compileGraph(prefix: string, q: Quest, timings?: ReadonlyMap<string,number>, levelPoints = false) {
  const files = new Map<string, string>();
  const texts = new Map<string, string>();
  const voices: VoiceLine[] = [];
  function text(kind: string, key: string, value: string) {
    const id = prefix + '_' + key;
    if (texts.has(id)) throw new Error('Duplicate text id ' + id);
    texts.set(id, value);
    return tag(kind, `StringName="${id}" Text="${xml(value)}"`);
  }
  const quest = prefix + '_quest';
  const dialogue = (actor: string) => prefix + '_talk_' + actor;
  const alias = (actor: string) => prefix + '_who_' + actor;
  const point = (place: string) => prefix + '_at_' + place;
  const destinations = new Set(levelPoints ? q.steps.slice(1).flatMap(s => s.markerPlace ? [s.markerPlace] : []) : []);
  const areas = new Set(levelPoints ? q.steps.slice(1).flatMap(s => s.markerArea ? [s.markerArea] : []) : []);
  const marker = (s:Step) => s.markerArea && areas.has(s.markerArea) ? prefix+'_area_'+s.markerArea : s.markerPlace && destinations.has(s.markerPlace) ? point(s.markerPlace) : alias(s.actor);
  const souls = q.cast.filter(a => a.talks).map(a =>
    tag('SoulAsset', `Name="${alias(a.did)}" SharedSoulGuids="${a.guid}"`));
  const soulAssets = tag('Assets','',...souls);
  const objectiveAssets = tag('Assets','',...souls,...[...destinations].map(p => tag('TagPointAsset',named(point(p)))),
    ...[...areas].map(a=>tag('TriggerAreaAsset',named(prefix+'_area_'+a))));
  const intro = q.steps[0]!;
  const steps = q.steps.slice(1);
  const advances = (s: Step) => s.choices.filter(c => c.next !== '$leave');
  const routes = q.steps.flatMap(s => advances(s).map(c => ({s, c, key: event(s, c)})));
  const endings = routes.filter(r => r.c.next === '$end');
  const memories = new Map<string,string>();
  for (const s of q.steps) for (const c of s.choices) if (c.requires) {
    const {step,choice} = c.requires;
    memories.set('known_' + step + '_' + choice, 'state_' + step + '.Done_' + choice);
  }
  const outputs = new Map([['q_active', 'questState.Active'], ['q_done', 'questState.Done']]);
  if (q.showQuestGiver) outputs.set('q_unstarted','questState.None');
  for (const [name, source] of memories) outputs.set(name,source);
  const nodes = [tag('State', 'Name="questState" RequiredForOutput="kutnohorsko" TypeT="wh::questmodule::QuestProgress"',
    ...advances(intro).map(c => edge(event(intro, c), 'SetActive')),
    ...endings.map(r => edge(r.key, 'SetDone')))];
  const types: string[] = [], objectives: string[] = [];
  for (const s of steps) {
    const obj = prefix + '_obj_' + s.id;
    const type = prefix + '_progress_' + s.id;
    const state = 'state_' + s.id;
    outputs.set(stage(s), state + '.Active');
    nodes.push(tag('State', `Name="${state}" RequiredForOutput="kutnohorsko" TypeT="${type}"`,
      ...routes.filter(r => r.c.next === s.id).map(r => edge(r.key, 'SetActive')),
      ...advances(s).map(c => edge(event(s, c), 'SetDone_' + c.id))),
      tag(obj, `Name="visual_${s.id}" RequiredForOutput="kutnohorsko"`, edge(state + '.State', 'Progress')));
    types.push(tag('Type', `TypeName="${type}"`,
      '<StateTypeEnumeration Name="None" ObjectiveValueType="None" />',
      '<StateTypeEnumeration Name="Active" ObjectiveValueType="Started" />',
      ...advances(s).map(c => tag('StateTypeEnumeration', `Name="Done_${c.id}" ObjectiveValueType="Completed"`))));
    objectives.push(tag('Objective', `TypeT="${type}" Name="${obj}"`,
      text('LocalizedName', 'objective_' + s.id, s.objective),
      tag('Logs', '', '<EnumLog Type="None" Name="None" />',
        tag('EnumLog', `Type="Started" Name="Active"${s.markerActor || s.markerArea || s.markerPlace ? ' IsTracked="true"' : ''} Marker="${marker(s)}"`, text('Log', 'active_' + s.id, s.log)),
        ...advances(s).map(c => tag('EnumLog', `Type="Completed" Name="Done_${c.id}"`,
          text('Log', 'done_' + event(s,c), c.completed ?? c.prompt))))));
  }
  for (const {s,c,key} of routes) {
    if (c.epilogue) outputs.set(ended(s, c), `state_${s.id}.Done_${c.id}`);
    if (c.reward) nodes.push(tag('AddReward', named('reward_' + key), edge(key, 'AddReward'),
      tag('Rewards', '', tag('MoneyReward', `Amount="${c.reward}"`))));
  }
  files.set(quest, wrap(tag('Quest', named(quest) + ' Type="Side"',
    tag('Ports', '', ...routes.map(r => port(r.key, 'In', 'trigger')), ...Array.from(outputs.keys(), n => port(n, 'Out', 'bool'))),
    tag('Nodes', '', ...nodes, tag('Output', named('Output'), edge('questState.State', 'Progress'),
      ...Array.from(outputs, ([to, from]) => edge(from, to)))),
    tag('Types', '', ...types), objectiveAssets,
    text('Text', 'title', q.title),
    text('QuestName', 'name', q.title), text('QuestDescription', 'description', q.description),
    tag('Objectives', '', ...objectives))));
  const moduleNodes = [tag(quest, named(quest), ...routes.map(r => edge(dialogue(r.s.actor) + '.' + r.key, r.key)))];
  if (q.showQuestGiver) moduleNodes.push(tag('ShowMapMarker',named('giver_marker'),
    tag('Asset',`Name="MarkerObject" Alias="${alias(intro.actor)}"`),
    tag('Constant','Name="MarkerType" Value="QuestGiver"'),edge(quest+'.q_unstarted','IsActive')));
  for (const actor of q.cast) {
    const {did, name, voicePrefix, skald, smallTalk, enclosedRole} = actor;
    const [regular, enclosed] = speakerRoles(prefix,actor);
    const questRole = (enclosed ?? regular!).name;
    const topics = q.steps.filter(s => s.actor === did);
    const after = endings.filter(r => r.c.epilogue?.actor === did);
    if (!topics.length && !after.length && !smallTalk) continue;
    const dialog = dialogue(did);
    const inputs: string[] = [], ports: string[] = [];
    const gates = new Set<string>();
    function gate(n: string) {
      if (!gates.has(n)) {
        gates.add(n);
        inputs.push(edge(quest + '.' + n, n));
        ports.push(port(n, 'In', 'bool'));
      }
      return `Port('${n}')`;
    }
    function answer(base: string, reply: string | string[], openingRole?:string) {
      const parts = typeof reply === 'string' ? [reply] : reply;
      // UiPrompt supplies the menu text but does not bind the player. Shipped
      // conversations use a silent HENRY response before the opening NPC line.
      return tag('Elements', '', openingRole ? '<Response Role="HENRY" />' : '',
        ...parts.map((value,i) => response(i ? base + '_part' + (i+1) : base, value, i === 0, openingRole ?? questRole)));
    }
    function response(key: string, value: string, first: boolean, role:string) {
      voices.push({id: prefix + '_' + key, actor: prefix + '_' + did, text: value,
        namespace: prefix, abbreviation: voicePrefix ?? defaultVoice.get(skald.voice), speech: actor.speech});
      const measured = timings?.get(prefix + '_' + key);
      if (timings && !measured) throw new Error('Render voices for missing line ' + prefix + '_' + key);
      const duration = measured ? (Math.ceil(measured * 10) / 10).toFixed(1) : Math.max(1.5, value.length / 14).toFixed(1);
      return tag('Response', `Role="${role}" ReferenceLength="${duration}"`,
        text('Text', key, value), first ? '<Commands><CameraCommand /></Commands>' : '');
    }
    function option(s: Step, c: Choice) {
      const key = event(s,c);
      const prompt = text('UiPrompt', 'ask_' + key, c.prompt);
      const reply = answer('say_' + key, c.reply);
      const known = c.requires ? gate('known_' + c.requires.step + '_' + c.requires.choice) : '';
      const condition = [known, c.check ? '!ThisSequenceUsed()' : ''].filter(Boolean).join(' AND ');
      const when = condition ? ` EntryCondition="${condition}"` : '';
      if (c.next === '$leave') return tag('Sequence', named(key) + ' EndType="EndDialogue"' + when, prompt, reply);
      ports.push(port(key, 'Out', 'trigger'));
      if (!c.check && !c.delivery) return tag('Sequence', named(key) + ' EndType="EndDialogue"' + when, prompt, trigger(key), reply);
      let attrs: string, success: string, failure: string;
      if (c.delivery) {
        const delivery = prefix + '_give_' + key;
        const result = 'result_' + key;
        const label = delivery + '_label';
        texts.set(label, c.delivery === 'food' ? 'Etwas zu essen' : 'Bread / Brot');
        const template = readFileSync(join(import.meta.dirname, 'templates/delivery.xml'), 'utf8');
        files.set(delivery, template.replaceAll('{module}', delivery).replaceAll('{label}', label).replaceAll('{actor}', alias(did))
          .replace('{descriptor}',descriptor(c.delivery)).replace('{kind}',c.delivery));
        ports.push(port(result, 'In', 'DeliveryResult'));
        inputs.push(edge(delivery + '.deliveryresult', result));
        const actions = ['begin','accept','reject'];
        moduleNodes.push(tag(delivery, named(delivery), ...actions.map(action => {
          ports.push(port(action + '_' + key, 'Out', 'trigger'));
          return edge(dialog + '.' + action + '_' + key, action + 'delivery');
        })));
        attrs = '';
        success = `EntryCondition="Port('${result}')==Enum('DeliveryResult','Success')"`;
        failure = `EntryCondition="Port('${result}')!=Enum('DeliveryResult','Success')"`;
      } else {
        attrs = ` Type="Skillcheck" SkillCheck="${c.checkDifficulty ?? 'Medium'}" SkillCheckType="${c.check === 'intimidate' ? 'coerce' : 'persuade'}"`;
        success = 'SkillcheckCondition="Success"';
        failure = 'SkillcheckCondition="Fail"';
      }
      return tag('Sequence', named(key) + ' EndType="Decision" GrayOutIfSequencesUsed="Never"' + attrs + when, prompt,
        c.delivery ? trigger('begin_' + key) : '', '<Elements><Response Role="HENRY" /></Elements>',
        decision('dec_' + key, [
          tag('Sequence', `Name="ok_${key}" EndType="EndDialogue" ${success}`,
            c.delivery ? trigger('accept_' + key, key) : trigger(key), reply),
          tag('Sequence', `Name="fail_${key}" ${c.delivery ? 'EndType="GoTo" GoToDecision="dec_'+s.id+'"' : 'EndType="EndDialogue"'} ${failure}`,
            c.delivery ? trigger('reject_' + key) : '', answer('fail_' + key, c.failure!)),
        ], ' Autoselect="true"'));
    }
    const sequences = topics.map(s => {
      const questions = (s.questions ?? []).map(question => {
        const key = 'question_'+s.id+'_'+question.id;
        return tag('Sequence', named(key)+' EndType="GoTo" GoToDecision="dec_'+s.id+'"',
          text('UiPrompt','ask_'+key,question.prompt),answer('say_'+key,question.reply));
      });
      const when = s === intro ? `!${gate('q_active')} AND !${gate('q_done')}` : gate(stage(s));
      return tag('Sequence', `Name="topic_${s.id}" EntryCondition="${when}" EndType="Decision" GrayOutIfSequencesUsed="Never"`,
        text('UiPrompt', 'prompt_' + s.id, s.prompt), answer('reply_' + s.id, s.reply, questRole),
        decision('dec_' + s.id, [...questions,...s.choices.map(c => option(s,c))]));
    });
    for (const {s,c,key} of after) {
      const ep = c.epilogue!;
      sequences.push(tag('Sequence', `Name="after_${key}" EntryCondition="${gate(ended(s,c))}" EndType="EndDialogue"`,
        text('UiPrompt', 'after_ask_' + key, ep.prompt), answer('after_say_' + key, ep.reply, questRole)));
    }
    // This topic carries no quest ports. A speaker can be approached even before a lead is known.
    if (smallTalk) {
      const neutral=tag('Sequence', 'Name="small_talk" EndType="EndDialogue" GrayOutIfSequencesUsed="Never"',
        text('UiPrompt','ask_small_'+did,smallTalk.prompt),answer('say_small_'+did,smallTalk.reply,regular!.name));
      if (enclosedRole) {
        const aside=prefix+'_aside_'+did;
        files.set(aside,wrap(tag('FaderDialog',named(aside),tag('Ports',''),
          text('Text','aside_'+did,name),
          tag('Dialogue','TechnicalStatus="Enabled" AllowGreeting="false" AllowFarewell="false"',
            decision('dec1',[neutral],' Priority="General"')))));
        moduleNodes.push(tag(aside,named(aside)));
      } else sequences.push(neutral);
    }
    if (!sequences.length) continue;
    files.set(dialog, wrap(tag('FaderDialog', named(dialog), tag('Ports', '', ...ports),
      text('Text', 'dialog_' + did, q.title + ' — ' + name),
      tag('Dialogue', 'TechnicalStatus="Enabled" AllowGreeting="false" AllowFarewell="false"',
        decision('dec1', sequences, enclosedRole ? ' Priority="SideQuestSubmission"' : ' Priority="General"')))));
    moduleNodes.push(tag(dialog, named(dialog), ...inputs));
  }
  const module = wrap(tag('Module', named(prefix) + (timings ? ' VoiceNamespace="true"' : ''),
    tag('Definitions', '', ...Array.from(files.keys(), n => tag('Definition', `File="${prefix}/${n}.xml"`))),
    tag('Nodes', '', ...moduleNodes), soulAssets, tag('Text', `Text="${xml(q.title)}"`)));
  return { module, files, texts, voices };
}
