/**
 * Integration test: real Clinic handlers, auth, Airtable adapter, portal, materials,
 * phase guides and audit logic. Only Clerk, entitlement, PDF storage, and the
 * Airtable transport are replaced. No external fetch can occur.
 * Run: node --test tests/clinic-portal-isolated-flow.test.mjs (Node >=22.15).
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const stub = source => 'data:text/javascript,' + encodeURIComponent(source)
const mocked = {
  'server-only': '',
  'react': 'export const cache = f => f',
  '@clerk/nextjs/server': 'export const currentUser = async () => globalThis.__aqslimTestUser; export const clerkClient = async () => {throw new Error("Unexpected Clerk mutation or read")}',
  'next/server': 'export const NextResponse = Response; export const NextRequest = Request',
  'next/cache': 'export const revalidatePath = path => globalThis.__aqslimRevalidations.push(path)',
  '@/lib/ai-entitlement-access': 'export const evaluateAiEntitlementAccess = async () => ({allowed:true})',
  '@/lib/private-phase-guide-store': 'export const privatePhaseGuidesEnabled = () => true; export const readPrivatePhasePdf = async () => new TextEncoder().encode("%PDF-1.4 mock")',
  '@/lib/preview-entitlement-store': 'export const getPortalAccessRecordByPatientRecordId = async input => globalThis.__aqslimTestEntitlement?.(input) ?? null',
}
registerHooks({
  resolve(specifier, context, next) {
    if(specifier==='./preview-entitlement-store') return {url:stub(mocked['@/lib/preview-entitlement-store']),shortCircuit:true}
    if (Object.hasOwn(mocked, specifier)) return {url:stub(mocked[specifier]),shortCircuit:true}
    if (specifier.startsWith('@/')) {
      const url = new URL(specifier.slice(2) + (specifier.endsWith('.ts')?'':'.ts'),root)
      return next(url.href,context)
    }
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
      const url = new URL(specifier + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(url))) return next(url.href,context)
    }
    return next(specifier,context)
  }
})
// The base ID is used only as a scope marker; the fake transport below is installed
// before importing any application modules. There are no real credentials.
Object.assign(process.env, {
  AIRTABLE_BASE_ID:'appuUHRs26ATXnZjf', AIRTABLE_PAT:'TEST_ONLY_NOT_A_CREDENTIAL',
  VERCEL_ENV:'production', VERCEL_GIT_COMMIT_REF:'main', MYAQ_CLINIC_ENABLED:'enabled',
  MYAQ_CLINIC_WRITES_PAUSED:'false', ADMIN_EMAILS:'admin@example.test',
  MYAQ_CLINIC_COLLABORATOR_EMAILS:'admin@example.test'
})
globalThis.__aqslimRevalidations = []
const id = n => 'rec' + String(n).padStart(14,'0')
const A=id(1), B=id(2), PA=id(11), PB=id(12)
const person = (patientId, planId, email) => ({id:patientId,fields:{
  'Nombre Completo':'Paciente Ficticio', Email:email, 'Unidad de Peso':'kg',
  'Plan AQSLIM':[planId], 'Idioma Preferido':'Español'
}})
const patients = new Map([[A,person(A,PA,'a@example.test')],[B,person(B,PB,'b@example.test')]])
const plan = (patientId, planId, phase, initial, current) => ({id:planId,fields:{
  'ID Cliente':[patientId], 'Notas del Plan':'Plan simulado '+phase,
  'Fase Actual':phase,'Semana en Fase Actual':1,'Fecha Inicio Fase Actual':'2026-12-01',
  'Fecha Inicio Tratamiento':'2026-12-01','Dieta en Nutrimind':'Simulado '+phase,
  'Instrucciones Especiales':'Solo prueba técnica','Nivel Kenkho Path':'Start',
  'Peso Inicio (kg)':initial,'Peso Actual (kg)':current,'Peso Meta (kg)':initial-10
}})
const plans = new Map([[PA,plan(A,PA,'Jing',80,79)],[PB,plan(B,PB,'Xue',90,89)]])
const consultation=(n,p,date,weight)=>({id:id(n),fields:{'ID Cliente':[p],'Fecha Consulta':date,'Peso (kg)':weight}})
const consultations = [consultation(21,A,'2026-12-01',80),consultation(22,A,'2026-12-06',79),consultation(23,B,'2026-12-06',89)]
const drafts=new Map(), events=new Map(), writes=[]
let nextId=100
const keyField='fldveDoqvsLCaIX7F'
const mapping = {
  fldsvAWD2ZSSmDDBV:'Nombre Cliente',fldQb7JzeqeelSkOL:'Notas del Plan',
  fldYRudQhtyJUxWf9:'Fecha Inicio Tratamiento', 'Fase Actual':'Fase Actual',
  fld8w3QhNfAzjByAI:'Semana en Fase Actual',fldHugDraBhgct0SC:'Fecha Inicio Fase Actual',
  fldd7wEqWMjsnLRn8:'Calorías Objetivo',flda5XjZWTO4lslEn:'Dieta en Nutrimind',
  fldITr5A5DNLVOdKE:'Instrucciones Especiales',fldttwtndHWgzgBlP:'Nivel Kenkho Path',
  fldtjvUovy3E5DsL7:'Peso Inicio (kg)',fldhzEgeA0Ozo9amr:'Peso Actual (kg)',fldQ1ZGeKxckEuM0a:'Peso Meta (kg)',
  fld5egFOgztSG8qgU:'ID Cliente'
}
const json = (value,status=200)=>Response.json(value,{status})
const assertSynthetic = (idValue)=>assert.ok([A,B,PA,PB,...drafts.keys(),...events.keys()].includes(idValue),'Unexpected record: '+idValue)
globalThis.fetch = async (input,init={})=>{
  const url = new URL(String(input)), method=init.method??'GET'
  assert.equal(url.origin,'https://api.airtable.com','External fetch blocked')
  assert.ok(url.pathname.startsWith('/v0/'+process.env.AIRTABLE_BASE_ID+'/'))
  assert.equal(new Headers(init.headers).get('authorization'),'Bearer TEST_ONLY_NOT_A_CREDENTIAL')
  const [, , , encodedTable, recordId] = url.pathname.split('/')
  const table=decodeURIComponent(encodedTable)
  const body=init.body?JSON.parse(init.body):null
  if(method!=='GET') writes.push({table,recordId,body})
  if(table==='tblek9goIGKMRJKXJ'){
    if(method==='PATCH'){
      assertSynthetic(recordId);assert.deepEqual(Object.keys(body.fields),['fldpU1kw9F3aTArWQ'])
      patients.get(recordId).fields['Notas Generales']=body.fields.fldpU1kw9F3aTArWQ
      return json(patients.get(recordId))
    }
    assert.equal(method,'GET')
    if(recordId){assertSynthetic(recordId);return json(patients.get(recordId)??{},patients.has(recordId)?200:404)}
    const formula=url.searchParams.get('filterByFormula')??''
    const email=formula.match(/"([^"]+)"/)?.[1]
    return json({records:[...patients.values()].filter(p=>p.fields.Email===email)})
  }
  if(table==='Consultas'||table==='tblCA6HruBsrZdXbZ'){
    if(recordId){
      const item=consultations.find(item=>item.id===recordId);assert.ok(item,'Unexpected consultation')
      if(method==='PATCH'){assert.equal(table,'Consultas');assert.ok(Object.keys(body.fields).every(k=>['Peso (kg)','Notas del Terapeuta'].includes(k)));Object.assign(item.fields,body.fields)}
      else assert.equal(method,'GET')
      return json(item)
    }
    assert.equal(method,'GET')
    return json({records:consultations}) // Same-name collision deliberately returned by transport.
  }
  if(table==='tblgOIGTREU63FdW0') {
    assert.equal(method,'GET')
    return json({records:[{id:id(31),fields:{Cliente:[A],Peso:79,Fecha:'2026-12-07'}},{id:id(32),fields:{Cliente:[B],Peso:89,Fecha:'2026-12-07'}}]})
  }
  if(table==='tbl0cTWsYqv4R5n3u') {
    assert.equal(method,'GET')
    const weight=(n,p,w)=>({id:id(n),fields:{fldn6SMSHrgaU3hho:'live:'+p+':weight',fld8yPs9SOAw3Osbv:[p],fld0XkzcSxuahpefr:p,fldrvTUQukYeqYtsi:'2026-12-08',fldrKPVZUHzJVX2IM:'Actualización de peso',fldWZT9PKGJACROwu:w,fldocfmCBmCS0Unis:'kg'}})
    return json({records:[weight(41,A,78),weight(42,B,88)]})
  }
  if(table==='Plan AQSLIM'||table==='tblO1xi8kyIcpw5cY'){
    if(method==='GET'){assertSynthetic(recordId); return json(plans.get(recordId)??{},plans.has(recordId)?200:404)}
    assert.equal(method,'PATCH');assertSynthetic(recordId)
    const record=plans.get(recordId);assert.ok(record)
    for(const [key,value] of Object.entries(body.fields)){assert.ok(mapping[key],key);record.fields[mapping[key]]=value}
    return json(record)
  }
  if(table==='tblSaxNRZxJLpsnIm'||table==='tbljMLa7RCRzBYZBI'){
    const store=table==='tblSaxNRZxJLpsnIm'?drafts:events
    if(method==='GET'){
      if(recordId){assertSynthetic(recordId);return json(store.get(recordId)??{},store.has(recordId)?200:404)}
      const formula=url.searchParams.get('filterByFormula')??''
      const items=[...store.values()]
      return json({records:store===drafts?items.filter(r=>formula.includes(r.fields[keyField])):items})
    }
    if(method==='POST'){const result=body.records.map(rec=>({id:id(nextId++),fields:rec.fields}));result.forEach(rec=>store.set(rec.id,rec));return json({records:result})}
    assert.equal(method,'PATCH')
    if(recordId){assertSynthetic(recordId);Object.assign(store.get(recordId).fields,body.fields);return json(store.get(recordId))}
    const records=body.records.map(rec=>{assertSynthetic(rec.id);Object.assign(store.get(rec.id).fields,rec.fields);return store.get(rec.id)})
    return json({records})
  }
  throw new Error('Unexpected transport route '+url.pathname)
}
const auth=await import('../lib/auth.ts')
const portal=await import('../lib/patient-portal.ts')
const materials=await import('../lib/patient-materials.ts')
const route=await import('../app/api/preview/clinic-plans/route.ts')
const adminRoute=await import('../app/api/preview/clinic-patient-administration/route.ts')
const consultAdmin=await import('../lib/clinic-consultation-admin.ts')
const consultPolicy=await import('../lib/clinic-consultation-admin-policy.ts')
const patientAdmin=await import('../lib/clinic-patient-administration-policy.ts')
const airtable=await import('../lib/airtable.ts')
const visitSource=await import('../lib/clinic-consultation-source.ts')
const matRoute=await import('../app/api/preview/clinic-plan-materials/route.ts')
const guideRoute=await import('../app/my-aqslim/materials/phase-document/route.ts')
globalThis.__aqslimTestEntitlement = ({patientRecordId,canonicalSubjectId}) => {
  assert.equal(canonicalSubjectId,globalThis.__aqslimTestUser.id)
  assert.ok([A,B].includes(patientRecordId))
  return {record:{tier:'portal_basic',status:'active',lastCompletedVisit:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date()),override:null,accessExpires:null}}
}
const guideRequest=phase=>new Request('https://clinic.example.test/my-aqslim/materials/phase-document?phase='+phase)
const setUser=(email,patientId,verified=true)=>{
  globalThis.__aqslimTestUser={id:'clerk-test-'+email,primaryEmailAddressId:'primary',
    emailAddresses:[{id:'primary',emailAddress:email,verification:{status:verified?'verified':'unverified'}}],
    privateMetadata:patientId?{aqslimPatientId:patientId}:{}}
}
const req=(method,body,patientId=A,origin='https://clinic.example.test')=>{
  const url=new URL('https://clinic.example.test/api?patientId='+patientId)
  return {nextUrl:url,headers:new Headers({origin}),json:async()=>body,method}
}
const draftBody={patientId:A,planLabel:'Plan simulado Qi',treatmentStart:'2026-12-01',phase:'Qi',phaseStart:'2026-12-14',phaseWeek:1,dietName:'Simulado Qi',specialInstructions:'Solo prueba técnica',kenkhoTier:'Start',visitCadenceDays:7,startingWeightKg:80,currentWeightKg:78,goalWeightKg:70,calorieTarget:null,status:'Ready for Review'}
test('real portal resolves binding, unique verified email, progress and same-name collision',async()=>{
  setUser('a@example.test',A)
  const a=await portal.getPatientPortalData()
  assert.equal(a.clienteId,A);assert.equal(a.phase,'Jing');assert.equal(a.initialWeight,80);assert.equal(a.currentWeight,78)
  assert.deepEqual(a.measurements.map(m=>m.id),[id(21),id(22),id(31),'clinic:'+id(41)])
  setUser('b@example.test',null)
  const b=await portal.getPatientPortalData()
  assert.equal(b.clienteId,B);assert.equal(b.phase,'Xue');assert.equal(b.currentWeight,88)
  assert.ok(!b.measurements.some(m=>a.measurements.some(n=>n.id===m.id)))
  await assert.rejects(()=>auth.requirePatientOwnership(A,'portal:read:self'),{code:'FORBIDDEN'})
  await assert.rejects(()=>auth.requireCapability('patients:write:any'),{code:'FORBIDDEN'})
  assert.equal((await route.GET(req('GET',null,A))).status,403)
  assert.equal((await route.POST(req('POST',draftBody))).status,403)
  assert.equal((await matRoute.GET(req('GET',null,A))).status,403)
  assert.equal(writes.length,0)
})
test('anonymous, missing and ambiguous identity cannot read a patient',async()=>{
  globalThis.__aqslimTestUser=null
  await assert.rejects(()=>portal.getPatientPortalData(),{code:'UNAUTHENTICATED'})
  setUser('missing@example.test',null)
  assert.equal(await portal.getPatientPortalData(),null)
  const old=patients.get(B).fields.Email
  patients.get(B).fields.Email='a@example.test'
  try{setUser('a@example.test',null);assert.equal(await portal.getPatientPortalData(),null)}
  finally{patients.get(B).fields.Email=old}
})
test('unverified email cannot claim a patient or administrative identity',async()=>{
  setUser('a@example.test',null,false)
  await assert.rejects(()=>portal.getPatientPortalData(),{code:'UNAUTHENTICATED'})
  setUser('admin@example.test',null,false)
  assert.notEqual((await auth.getActor())?.role,'admin')
})
test('save draft, change from Jing to Qi, publish, verify, refresh patient and materials',async()=>{
  setUser('admin@example.test',null)
  const stale=await route.PUT(req('PUT',{patientId:A,confirmation:'wrong'}));assert.equal(stale.status,400)
  const saved=await route.POST(req('POST',draftBody))
  const saveData=await saved.json()
  assert.equal(saved.status,200,JSON.stringify(saveData));assert.equal(saveData.draft.phase,'Qi')
  const pending=await route.GET(req('GET',null));const pendingData=await pending.json()
  assert.equal(pendingData.livePlan.phase,'Jing');assert.equal(pendingData.draft.phase,'Qi')
  setUser('a@example.test',A)
  assert.equal((await portal.getPatientPortalData()).phase,'Jing')
  assert.ok((await materials.getPatientPortalMaterials(1)).materials.some(m=>m.id==='phase-guide-jing'))
  setUser('admin@example.test',null)
  const publishBody={patientId:A,confirmation:'PUBLICAR PLAN PREVIEW',expectedDraftId:saveData.draft.id,expectedDraftUpdatedAt:saveData.draft.updatedAt}
  assert.equal((await route.PUT(req('PUT',{...publishBody,expectedDraftUpdatedAt:'stale'}))).status,409)
  const published=await route.PUT(req('PUT',publishBody));const result=await published.json()
  assert.equal(published.status,200,JSON.stringify(result));assert.equal(result.auditVerified,true);assert.equal(result.livePlan.phase,'Qi')
  assert.ok(globalThis.__aqslimRevalidations.includes('/my-aqslim/materials'))
  assert.equal(events.size,1)
  setUser('a@example.test',A)
  const own=await portal.getPatientPortalData()
  assert.equal(own.phase,'Qi');assert.equal(own.weekInPhase,1);assert.equal(own.phaseStartDate,'2026-12-14');assert.equal(own.currentWeight,78)
  const mat=await materials.getPatientPortalMaterials(1)
  assert.deepEqual(mat.materials.map(m=>m.id),['phase-guide-qi','phase-document-qi'])
  const guide=await guideRoute.GET(guideRequest('qi'));assert.equal(guide.status,200)
  assert.match(guide.headers.get('content-type'),/application\/pdf/)
  assert.match(guide.headers.get('cache-control'),/no-store/)
  assert.equal((await guideRoute.GET(guideRequest('jing'))).status,404)
  setUser('b@example.test',null)
  assert.equal((await portal.getPatientPortalData()).phase,'Xue')
  assert.equal(plans.get(PB).fields['Fase Actual'],'Xue')
  assert.equal((await guideRoute.GET(guideRequest('qi'))).status,404)
  assert.equal((await guideRoute.GET(guideRequest('xue'))).status,200)
})
test('foreign plan link cannot reveal another plan or materials and cannot publish over it',async()=>{
  const old=patients.get(A).fields['Plan AQSLIM']
  patients.get(A).fields['Plan AQSLIM']=[PB]
  try{
    setUser('a@example.test',A)
    const data=await portal.getPatientPortalData()
    assert.equal(data.phase,null);assert.equal(data.planName,null)
    assert.deepEqual((await materials.getPatientPortalMaterials(1)).materials,[])
    assert.equal((await guideRoute.GET(guideRequest('xue'))).status,404)
    setUser('admin@example.test',null)
    assert.equal((await matRoute.GET(req('GET',null,A))).status,404)
    const draft=await route.POST(req('POST',draftBody))
    assert.equal(draft.status,200)
    const saved=await draft.json()
    const before=writes.length
    const publish=await route.PUT(req('PUT',{patientId:A,confirmation:'PUBLICAR PLAN PREVIEW',expectedDraftId:saved.draft.id,expectedDraftUpdatedAt:saved.draft.updatedAt}))
    assert.equal(publish.status,409)
    assert.equal(writes.length,before)
    assert.equal(plans.get(PB).fields['Fase Actual'],'Xue')
  } finally {patients.get(A).fields['Plan AQSLIM']=old}
})
test('all four phases sync through actual handlers and switch guide without touching patient B',async()=>{
  for(const phase of ['Xue','Yang Sheng','Jing','Qi']){
    setUser('admin@example.test',null)
    const save=await route.POST(req('POST',{...draftBody,phase,planLabel:'Plan simulado '+phase,dietName:'Simulado '+phase}))
    assert.equal(save.status,200)
    const entry=(await save.json()).draft
    const published=await route.PUT(req('PUT',{patientId:A,confirmation:'PUBLICAR PLAN PREVIEW',expectedDraftId:entry.id,expectedDraftUpdatedAt:entry.updatedAt}))
    assert.equal(published.status,200)
    setUser('a@example.test',A)
    const own=await portal.getPatientPortalData()
    const slug=phase.toLowerCase().replace(/\s+/g,'-')
    assert.equal(own.phase,phase)
    assert.deepEqual((await materials.getPatientPortalMaterials(1)).materials.map(m=>m.id),['phase-guide-'+slug,'phase-document-'+slug])
    assert.equal((await guideRoute.GET(guideRequest(slug))).status,200)
    assert.equal(plans.get(PB).fields['Fase Actual'],'Xue')
  }
})
test('private PDF access is denied for sessions without entitlement and anonymous sessions',async()=>{
  const prev=globalThis.__aqslimTestEntitlement
  try{
    globalThis.__aqslimTestEntitlement=()=>null
    setUser('a@example.test',A)
    assert.equal((await guideRoute.GET(guideRequest('qi'))).status,403)
    globalThis.__aqslimTestUser=null
    assert.equal((await guideRoute.GET(guideRequest('qi'))).status,401)
  }finally{globalThis.__aqslimTestEntitlement=prev}
})
test('an incomplete consultation can be voided, restored and corrected without deleting a record or changing other fields',async()=>{
  const fixture={id:id(51),fields:{'ID Cliente':[A],'Fecha Consulta':'2026-12-05','Tipo de Consulta':'Cliente subsecuente','Notas del Terapeuta':'Synthetic clinical note'}}
  consultations.push(fixture)
  patients.get(A).fields.Consultas=[id(21),id(22),fixture.id]
  setUser('admin@example.test',null)
  const snapshot=await consultAdmin.reviewConsultationAdministration(A,fixture.id)
  assert.equal(snapshot.review.missingWeight,true)
  const command={patientId:A,consultationId:fixture.id,actor:'admin@example.test',fingerprint:snapshot.review.fingerprint}
  await assert.rejects(()=>consultAdmin.executeConsultationAdministration({...command,action:'void',reason:'Fictitious duplicate',confirmation:'bad'}),/CONFIRMATION/)
  const voided=await consultAdmin.executeConsultationAdministration({...command,action:'void',reason:'Fictitious duplicate',confirmation:'ANULAR CONSULTA'})
  assert.equal(voided.review.state,'voided')
  assert.ok(!consultations.find(c=>c.id===fixture.id).fields['Peso (kg)'])
  assert.ok((await airtable.getConsultasForPatient(patients.get(A),true)).some(c=>c.id===fixture.id))
  assert.ok(!(await airtable.getConsultasForPatient(patients.get(A))).some(c=>c.id===fixture.id))
  assert.ok(!(await visitSource.getLinkedClinicConsultationsByPatientId(A)).some(c=>c.id===fixture.id))
  await assert.rejects(()=>consultAdmin.executeConsultationAdministration({...command,action:'restore',reason:'Fictitious correction',confirmation:'RESTAURAR CONSULTA'}),/REVIEW_CHANGED/)
  const restored=await consultAdmin.executeConsultationAdministration({...command,fingerprint:voided.review.fingerprint,action:'restore',reason:'Fictitious correction',confirmation:'RESTAURAR CONSULTA'})
  assert.equal(restored.review.state,'active');assert.equal(restored.review.history.length,2)
  assert.equal(consultPolicy.consultationAdministration(fixture.fields['Notas del Terapeuta']).notes,'Synthetic clinical note')
  const before=structuredClone(fixture.fields)
  const corrected=await consultAdmin.executeConsultationAdministration({...command,fingerprint:restored.review.fingerprint,action:'weight',weight:'79',unit:'kg',confirmation:'REGISTRAR PESO'})
  assert.equal(corrected.review.missingWeight,false)
  assert.deepEqual(fixture.fields,{...before,'Peso (kg)':79})
  assert.ok((await airtable.getConsultasForPatient(patients.get(A))).some(c=>c.id===fixture.id))
  setUser('a@example.test',A)
  assert.ok((await portal.getPatientPortalData()).measurements.some(m=>m.id===fixture.id))
  assert.ok(!consultations.find(c=>c.id===id(23)).fields['Notas del Terapeuta'])
  await assert.rejects(()=>consultAdmin.reviewConsultationAdministration(B,fixture.id),/SCOPE_MISMATCH/)
  fixture.fields['Monto Cobrado ($)']=30
  const paid=await consultAdmin.reviewConsultationAdministration(A,fixture.id)
  const writesBefore=writes.length
  await assert.rejects(()=>consultAdmin.executeConsultationAdministration({...command,fingerprint:paid.review.fingerprint,action:'void',reason:'No accidental financial loss',confirmation:'ANULAR CONSULTA'}),/VOID_BLOCKED/)
  assert.equal(writes.length,writesBefore)
  delete fixture.fields['Monto Cobrado ($)']
})
test('manual portal suspension is reversible and does not archive the patient or change payments, plans or consultations',async()=>{
  setUser('admin@example.test',null)
  const request=(action,body)=>({...req(body?'POST':'GET',body,A),nextUrl:new URL('https://clinic.example.test/api?patientId='+A+'&action='+action)})
  const before=structuredClone(patients.get(A))
  const review=(await (await adminRoute.GET(request('pause_portal'))).json()).review
  assert.equal(review.executionEnabled,true)
  const body={patientId:A,action:'pause_portal',fingerprint:review.fingerprint,reason:'Synthetic access pause',confirmation:'SUSPENDER ACCESO'}
  const paused=await adminRoute.POST(request('pause_portal',body));assert.equal(paused.status,200,JSON.stringify(await paused.clone().json()))
  assert.ok(patientAdmin.patientPortalPaused(patients.get(A)))
  assert.equal(patientAdmin.patientIsUnavailable(patients.get(A)),false)
  assert.deepEqual({...patients.get(A).fields,'Notas Generales':undefined},{...before.fields,'Notas Generales':undefined})
  setUser('a@example.test',A)
  assert.ok(await auth.isOwnPatientPortalPaused())
  await assert.rejects(()=>portal.getPatientPortalData(),{code:'FORBIDDEN'})
  await assert.rejects(()=>auth.requireCapability('buddy:chat'),{code:'FORBIDDEN'})
  await assert.rejects(()=>auth.requireCapability('appointments:book:self'),{code:'FORBIDDEN'})
  assert.equal((await adminRoute.POST(request('pause_portal',body))).status,403)
  setUser('b@example.test',null);assert.equal((await portal.getPatientPortalData()).clienteId,B)
  setUser('admin@example.test',null)
  const restoreReview=(await (await adminRoute.GET(request('resume_portal'))).json()).review
  const resumed=await adminRoute.POST(request('resume_portal',{...body,action:'resume_portal',fingerprint:restoreReview.fingerprint,confirmation:'REACTIVAR ACCESO',reason:'Synthetic access resume'}))
  assert.equal(resumed.status,200,JSON.stringify(await resumed.clone().json()))
  assert.equal(patientAdmin.patientPortalPaused(patients.get(A)),false)
  setUser('a@example.test',A);assert.equal((await portal.getPatientPortalData()).clienteId,A)
})
test('real unified Preview remains read-only even for admin',async()=>{
  process.env.VERCEL_ENV='preview'; process.env.VERCEL_GIT_COMMIT_REF='preview/clinic-myaq-unified-2026-12-14'
  setUser('admin@example.test',null)
  const before=writes.length
  assert.equal((await route.POST(req('POST',draftBody))).status,409)
  assert.equal((await route.PUT(req('PUT',{patientId:A,confirmation:'PUBLICAR PLAN PREVIEW'}))).status,409)
  const result=await (await route.GET(req('GET',null))).json();assert.equal(result.readOnly,true)
  assert.equal(writes.length,before)
  await assert.rejects(()=>consultAdmin.executeConsultationAdministration({patientId:A,consultationId:id(51),action:'void',fingerprint:'test',actor:'admin@example.test',reason:'Preview must not write',confirmation:'ANULAR CONSULTA'}),/READ_ONLY/)
  const pause=await adminRoute.POST(req('POST',{patientId:A,action:'pause_portal',confirmation:'SUSPENDER ACCESO',fingerprint:'test',reason:'Preview must not write'}))
  assert.equal(pause.status,409)
  assert.equal(writes.length,before)
})
