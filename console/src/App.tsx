import { BrowserRouter, Routes, Route } from 'react-router-dom';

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

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/setup" element={<Setup />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/traces" element={<Traces />} />
        <Route path="/logs" element={<Logs />} />
      </Routes>
    </BrowserRouter>
  );
}
