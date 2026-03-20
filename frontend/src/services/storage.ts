export interface Message {
  role: 'user' | 'ai';
  content: string;
  sources?: string[];
  timestamp: number;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  lastUpdated: number;
}

const STORAGE_KEY = 'clinical_atelier_chats';

export const storage = {
  getSessions: (): ChatSession[] => {
    const data = localStorage.getItem(STORAGE_KEY);
    if (!data) return [];
    try {
      return JSON.parse(data);
    } catch (e) {
      console.error('Failed to parse chat sessions', e);
      return [];
    }
  },

  saveSession: (session: ChatSession) => {
    const sessions = storage.getSessions();
    const index = sessions.findIndex(s => s.id === session.id);
    if (index >= 0) {
      sessions[index] = session;
    } else {
      sessions.unshift(session);
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  },

  getSession: (id: string): ChatSession | undefined => {
    const sessions = storage.getSessions();
    return sessions.find(s => s.id === id);
  },

  deleteSession: (id: string) => {
    const sessions = storage.getSessions();
    const filtered = sessions.filter(s => s.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
  }
};
