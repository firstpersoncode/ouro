import { useEffect, useState } from "react";

interface DashboardStatus {
  database: string;
  documents: number;
  conversations: number;
  migrations: number;
}

interface DocumentSummary {
  id: string;
  title: string;
  pageType: string;
  updatedAt: string | null;
}

interface ConversationSummary {
  id: string;
  title: string;
  conversationType: string;
  updatedAt: string | null;
}

interface DashboardData {
  status: DashboardStatus;
  documents: DocumentSummary[];
  conversations: ConversationSummary[];
}

async function loadDashboard(): Promise<DashboardData> {
  const [statusResponse, documentsResponse, conversationsResponse] = await Promise.all([
    fetch("/api/status"),
    fetch("/api/documents"),
    fetch("/api/conversations"),
  ]);
  if (!statusResponse.ok || !documentsResponse.ok || !conversationsResponse.ok) {
    throw new Error("Dashboard data could not be loaded.");
  }
  return {
    status: await statusResponse.json(),
    documents: await documentsResponse.json(),
    conversations: await conversationsResponse.json(),
  };
}

function formatDate(value: string | null): string {
  if (!value) return "Not yet updated";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function App() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    setLoading(true);
    try {
      setData(await loadDashboard());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dashboard data could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <main className="dashboard">
      <header className="dashboard__header">
        <div>
          <h1>Ouro Controller Dashboard</h1>
          <p>Local-only canonical state and readiness.</p>
        </div>
        <button type="button" className="dashboard__refresh" onClick={refresh} aria-label="Refresh dashboard">
          Refresh
        </button>
      </header>

      <section className="dashboard__status" aria-live="polite">
        {loading ? <p>Loading status...</p> : null}
        {error ? <p className="dashboard__error">{error}</p> : null}
        {data ? (
          <>
            <dl className="dashboard__metrics">
              <div>
                <dt>Database</dt>
                <dd>{data.status.database}</dd>
              </div>
              <div>
                <dt>Documents</dt>
                <dd>{data.status.documents}</dd>
              </div>
              <div>
                <dt>Conversations</dt>
                <dd>{data.status.conversations}</dd>
              </div>
              <div>
                <dt>Migrations</dt>
                <dd>{data.status.migrations}</dd>
              </div>
            </dl>
          </>
        ) : null}
      </section>

      {data ? (
        <>
          <section className="dashboard__panel" aria-labelledby="documents-heading">
            <h2 id="documents-heading">Documents</h2>
            <table>
              <caption>Canonical Controller documents</caption>
              <thead>
                <tr>
                  <th scope="col">Title</th>
                  <th scope="col">Type</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {data.documents.length === 0 ? (
                  <tr>
                    <td colSpan={3}>No documents initialized yet.</td>
                  </tr>
                ) : (
                  data.documents.map((document) => (
                    <tr key={document.id}>
                      <td>{document.title}</td>
                      <td>{document.pageType}</td>
                      <td>{formatDate(document.updatedAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>

          <section className="dashboard__panel" aria-labelledby="conversations-heading">
            <h2 id="conversations-heading">Conversations</h2>
            <table>
              <caption>Canonical Controller conversations</caption>
              <thead>
                <tr>
                  <th scope="col">Title</th>
                  <th scope="col">Type</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {data.conversations.length === 0 ? (
                  <tr>
                    <td colSpan={3}>No conversations initialized yet.</td>
                  </tr>
                ) : (
                  data.conversations.map((conversation) => (
                    <tr key={conversation.id}>
                      <td>{conversation.title}</td>
                      <td>{conversation.conversationType}</td>
                      <td>{formatDate(conversation.updatedAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </>
      ) : null}
    </main>
  );
}
