/** A page about one subject, written by a person. A bare filter needs none of this, so not every tag
 * gets a page. Money and health have none on purpose: experiences there are easily read as advice, and
 * nobody has set up the extra checking they would need. */
export type TopicPage={tag:string,name:string,title:string,intro:string,
  /** Details from tags.ts that belong here, for the links to narrower lists. */
  details:string[],ask:string,
  /** Stories to show first, by id. One that is hidden or loses its tag disappears by itself. */
  first:string[],near:string[]}
export const topicPages:Record<string,TopicPage>={
  career:{tag:'career',name:'Career',title:'Career stories',
    intro:'First jobs, interviews, changing jobs and the days at work that stay with you. These are personal accounts, not career advice.',
    details:['interviews','first-job','job-change','workplace'],ask:'What surprised you on your first day at work?',first:[],near:['education','business']},
  education:{tag:'education',name:'Education',title:'School and college stories',
    intro:'Exams, college life, teachers and projects that went right or wrong, told by the people who lived through them.',
    details:['exams','college-life','teachers','projects'],ask:'When did a project go wrong in college?',first:[],near:['career']},
  business:{tag:'business',name:'Business',title:'Stories about starting and running a business',
    intro:'Starting up, first customers and mistakes that cost something. These are personal accounts of what happened, not a guide to what you should do.',
    details:['starting-up','customers','mistakes','strategy'],ask:'How did your first customer find you?',first:[],near:['career']},
  travel:{tag:'travel',name:'Travel',title:'Travel stories',
    intro:'Solo trips, people met on the way and plans that fell apart. Personal stories about being somewhere else, not lists of places to see.',
    details:['solo-trip','people-met','adventure','culture'],ask:'When did a stranger make your day?',first:[],near:[]}
}
export type Count={stories:number,writers:number}
/** Which pages an editor has read and approved, from SCARR_TOPICS=career,travel. */
export const approved=(value=process.env.SCARR_TOPICS)=>new Set((value??'').split(',').map(s=>s.trim().toLowerCase()).filter(s=>Object.hasOwn(topicPages,s)))
/** Approval alone is not enough. A subject needs enough to read, by more than one or two people. */
export const enough=(n?:Count)=>!!n && n.stories>=8 && n.writers>=3
