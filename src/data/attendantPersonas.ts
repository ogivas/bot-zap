export interface AttendantPersona {
  name: string;
  firstName: string;
  gender: 'f' | 'm';
  role: string;
}

export const ATTENDANT_PERSONAS: AttendantPersona[] = [
  { name: 'Thiago Oliveira', firstName: 'Thiago', gender: 'm', role: 'Especialista' },
  { name: 'Lucas Mendes', firstName: 'Lucas', gender: 'm', role: 'Especialista' },
  { name: 'Rafael Costa', firstName: 'Rafael', gender: 'm', role: 'Especialista' },
  { name: 'Gabriel Ferreira', firstName: 'Gabriel', gender: 'm', role: 'Especialista' },
  { name: 'Bruno Carvalho', firstName: 'Bruno', gender: 'm', role: 'Especialista' },
  { name: 'Diego Almeida', firstName: 'Diego', gender: 'm', role: 'Especialista' },
  { name: 'Matheus Rocha', firstName: 'Matheus', gender: 'm', role: 'Especialista' },
  { name: 'Rodrigo Martins', firstName: 'Rodrigo', gender: 'm', role: 'Especialista' },
  { name: 'Felipe Santos', firstName: 'Felipe', gender: 'm', role: 'Especialista' },
  { name: 'Gustavo Ribeiro', firstName: 'Gustavo', gender: 'm', role: 'Especialista' },
];

export function formatAttendantDisplayName(attendant: { name: string }): string {
  return `${attendant.name} - Especialista`;
}

/**
 * Deterministically assigns a realistic Brazilian attendant persona per conversation ID
 * so every customer talks to a consistent random human name throughout the entire chat.
 */
export function getAttendantForConversation(conversationId?: string | null): AttendantPersona {
  if (!conversationId) {
    return ATTENDANT_PERSONAS[0];
  }
  let hash = 0;
  for (let i = 0; i < conversationId.length; i++) {
    hash = (hash * 31 + conversationId.charCodeAt(i)) >>> 0;
  }
  return ATTENDANT_PERSONAS[hash % ATTENDANT_PERSONAS.length];
}

export function pickRandomAttendant(): AttendantPersona {
  const index = Math.floor(Math.random() * ATTENDANT_PERSONAS.length);
  return ATTENDANT_PERSONAS[index];
}
