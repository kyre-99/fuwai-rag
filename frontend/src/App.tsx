import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ChatPage } from './pages/ChatPage';
import { KnowledgeBasePage } from './pages/KnowledgeBasePage';
import { SettingsPage } from './pages/SettingsPage';
import { HistoryPage } from './pages/HistoryPage';
import { useLocation } from 'react-router-dom';
import { isAuthenticated } from './services/auth';

const ChatPageWrapper = () => {
  const location = useLocation();
  return <ChatPage key={location.key} />;
};

const ProtectedRoute = ({ element }: { element: React.ReactElement }) => {
  if (!isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }
  return element;
};

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/chat" element={<ProtectedRoute element={<ChatPageWrapper />} />} />
        <Route path="/history" element={<ProtectedRoute element={<HistoryPage />} />} />
        <Route path="/knowledge" element={<ProtectedRoute element={<KnowledgeBasePage />} />} />
        <Route path="/settings" element={<ProtectedRoute element={<SettingsPage />} />} />
        <Route path="/training" element={<Navigate to="/chat" replace />} />
        <Route path="/status" element={<Navigate to="/chat" replace />} />
        <Route path="/" element={isAuthenticated() ? <Navigate to="/chat" replace /> : <Navigate to="/login" replace />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Router>
  );
}
