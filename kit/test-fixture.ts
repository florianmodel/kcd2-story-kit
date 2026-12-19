import { randomUUID } from 'node:crypto';

export function testQuest() {
  return {
    id: 'intro', title: 'A message', description: 'Carry a message.',
    showQuestGiver: true,
    places: [{id:'home', x:2302, y:1823, z:12}],
    cast: [
      {did:'guide', name:'Guide', guid:randomUUID(), place:'home'},
      {did:'contact', name:'Contact', guid:randomUUID(), place:'home'},
    ],
    steps: [
      {id:'start', actor:'guide', objective:'Speak to the contact', log:'Ask the contact',
       prompt:'What now?', reply:'Find the contact.', choices:[
         {id:'agree', prompt:'Agreed.', reply:'Go ahead.', next:'finish'},
       ]},
      {id:'finish', actor:'contact', objective:'Speak to the contact', log:'Deliver the message',
       prompt:'Your message?', reply:'I am listening.', markerActor:true, choices:[
         {id:'press', prompt:'Please help.', reply:'Very well.', next:'$end',
          check:'persuade' as const, failure:'Perhaps later.'},
         {id:'bread', prompt:'Offer bread.', reply:'Thank you.', next:'$end',
          delivery:'bread' as const, failure:'No bread?'},
         {id:'leave', prompt:'Goodbye.', reply:'Farewell.', next:'$leave'},
         {id:'settle', prompt:'Here is the message.', reply:'Understood.', next:'$end'},
       ]},
    ],
  };
}
