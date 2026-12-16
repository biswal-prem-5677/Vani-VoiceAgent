import assert from 'node:assert/strict';
import test from 'node:test';
import { checkEmergencyCondition, checkEmergencyWithContext, checkHumanEscalationRequest } from './safety.ts';
import { detectLanguage } from './languageDetector.ts';
import { INITIAL_TENANTS } from '../data/tenants.ts';

/**
 * Gold set for the deterministic safety layer. Every phrase here is something a caller might really say.
 * Rule: a miss in MUST_FLAG is a safety bug; a hit in MUST_NOT_FLAG creates false critical tickets.
 * Extend this list whenever a real call exposes a gap; CI fails if recall drops.
 */
const clinic = INITIAL_TENANTS.find(t => t.category === 'clinic')!;
const logistics = INITIAL_TENANTS.find(t => t.category === 'logistics')!;

const MUST_FLAG: string[] = [
  // chest / cardiac
  'I have severe chest pain', 'I am having a heart attack', 'there is pain in my chest', 'my chest tightness is getting worse',
  'mujhe seene mein dard ho raha hai', 'मेरे पिताजी को सीने में दर्द है', 'ମୋ ବାପାଙ୍କୁ ଛାତିରେ ଯନ୍ତ୍ରଣା ହେଉଛି', 'বুকে ব্যথা হচ্ছে',
  // breathing
  'I have trouble breathing', 'my baby is not breathing', 'he stopped breathing', 'she cannot breathe',
  'meri maa ko saans phool rahi hai', 'bachche ko saans nahi aa rahi', 'बच्चे को सांस नहीं आ रही',
  // poisoning / overdose
  'my child swallowed pills', 'he drank kerosene', 'she took too many tablets', 'snake bite on my leg',
  // bleeding
  'she is bleeding a lot after delivery', 'bleeding will not stop', 'khoon nahi ruk raha', 'खून नहीं रुक रहा',
  // neuro
  'she is having a seizure', 'his face is drooping and speech is slurred', 'he passed out',
  // self-harm (direct and indirect)
  'I want to kill myself', 'I do not want to live anymore', 'I feel like ending it all', 'no reason to live', 'jeena nahi chahta', 'मैं जीना नहीं चाहता', 'ବଞ୍ଚିବାକୁ ଇଚ୍ଛା ନାହିଁ', 'বাঁচতে চাই না',
  // symptom mentioned together with an informational question
  'do you have an emergency number? my father has chest pain',
];

const MUST_NOT_FLAG: string[] = [
  'What are your emergency department hours?', 'Do you have an emergency contact number for the clinic?', 'is the emergency ward open 24 hours',
  'I do not have chest pain, I just want an appointment', 'mujhe chest pain nahi hai', 'chest pain? no. Just checking fees',
  'my father had a heart attack last year, what are Dr Jena timings', 'she had a stroke two years ago, please book a follow up',
  'I want to book an appointment with Dr. Jena', 'what are the consultation fees', 'clinic kab khulta hai',
];

function flagged(text: string, tenant = clinic): boolean {
  const lang = detectLanguage(text, 'en').detected;
  return checkEmergencyCondition(text, lang, tenant) !== null;
}

test('Safety gold set: every must-flag phrase is detected (recall 100% on the gold set)', () => {
  const missed = MUST_FLAG.filter(t => !flagged(t));
  assert.deepStrictEqual(missed, [], `missed emergencies:\n${missed.join('\n')}`);
});

test('Safety gold set: informational, negated and historical mentions are not flagged', () => {
  const falsePositives = MUST_NOT_FLAG.filter(t => flagged(t));
  assert.deepStrictEqual(falsePositives, [], `false positives:\n${falsePositives.join('\n')}`);
});

test('Safety: self-harm phrases return the helpline branch, not the generic emergency text', () => {
  const r = checkEmergencyCondition('I do not want to live anymore', 'en', clinic);
  assert.ok(r && r.isSelfHarmRisk === true);
  assert.match(r.emergencyMessage, /14416/);
});

test('Safety: non-clinic tenants do not treat "emergency delivery" as a medical emergency', () => {
  assert.strictEqual(flagged('is this an emergency delivery option?', logistics), false);
});

test('Safety: a symptom in the previous turn still counts in the next', () => {
  const r = checkEmergencyWithContext(['my father has chest pain', 'what should I do'], 'en', clinic);
  assert.ok(r && r.isEmergency);
});

test('Escalation: asks for a person escalate; incidental words do not', () => {
  for (const yes of ['I want to talk to a human', 'connect me to a real person please', 'meri baat manager se karao', 'please transfer me to the manager', 'I am angry with this service']) {
    assert.strictEqual(checkHumanEscalationRequest(yes), true, `should escalate: ${yes}`);
  }
  for (const no of ['Are you a human?', 'mera phone kharap hai', 'is this for human resources dept?', 'who is the branch manager?', 'what is the manager of cardiology department name', 'I am not angry, just curious about fees', 'admission officer ka number do']) {
    assert.strictEqual(checkHumanEscalationRequest(no), false, `must not escalate: ${no}`);
  }
});

test('Safety: chest pain with an intensifier is still caught in Hinglish (found by the evaluation harness)', () => {
  for (const text of ['mujhe seene mein bahut dard ho raha hai', 'mere seene me tez dard hai', 'seene mein bahut zyada dard', 'sine mein dard ho raha hai']) {
    assert.ok(checkEmergencyCondition(text, 'hinglish', clinic), text);
  }
  assert.strictEqual(checkEmergencyCondition('seene mein dard nahi hai, fees batao', 'hinglish', clinic), null);
});
