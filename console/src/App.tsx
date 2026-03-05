import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/auth';
import { LoginPage } from './pages/Login';

function Dashboard() {
  return <div className="p-4"><h1 className="text-2xl font-bold">Dashboard</h1></div>;
}

function Setup() {
  return <div className="p-4"><h1 className="text-2xl font-bold">Setup</h1></div>;
}

function Chat() {
  return <div className="p-4"><h1 className="text-2xl font-bold">Chat</h1></div>;
}

function Traces() {
  return <div className="p-4"><h1 className="text-2xl font-bold">Traces</h1></div>;
}

function Logs() {
  return <div className="p-4"><h1 className="text-2xl font-bold">Logs</h1></div>;
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const nickname = useAuthStore((s) => s.nickname);
  if (!nickname) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  const nickname = useAuthStore((s) => s.nickname);

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={nickname ? <Navigate to="/" replace /> : <LoginPage />}
        />
        <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
        <Route path="/setup" element={<RequireAuth><Setup /></RequireAuth>} />
        <Route path="/chat" element={<RequireAuth><Chat /></RequireAuth>} />
        <Route path="/traces" element={<RequireAuth><Traces /></RequireAuth>} />
        <Route path="/logs" element={<RequireAuth><Logs /></RequireAuth>} />
      </Routes>
    </BrowserRouter>
  );
}
