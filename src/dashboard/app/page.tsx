"use client";

import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Container,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";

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
  if (statusResponse.status === 401 || documentsResponse.status === 401 || conversationsResponse.status === 401) {
    throw new Error("unauthenticated");
  }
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

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [token, setToken] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      setData(await loadDashboard());
      setError(null);
      setNeedsLogin(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Dashboard data could not be loaded.";
      if (message === "unauthenticated") {
        setNeedsLogin(true);
        setError(null);
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  };

  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoginError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!response.ok) {
        setLoginError("Login failed.");
        return;
      }
      setToken("");
      await refresh();
    } catch {
      setLoginError("Login failed.");
    }
  };
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setData(null);
    setNeedsLogin(true);
  };

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 3, flexWrap: "wrap" }}>
        <Box>
          <Typography variant="h4" component="h1">
            Ouro Controller Dashboard
          </Typography>
          <Typography variant="body1" color="text.secondary">
            Local-only canonical state and readiness.
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button variant="contained" onClick={refresh} aria-label="Refresh dashboard">
            Refresh
          </Button>
          {!needsLogin ? (
            <Button variant="outlined" onClick={logout} aria-label="Log out">
              Log out
            </Button>
          ) : null}
        </Box>
      </Box>

      {loading ? <CircularProgress aria-label="Loading dashboard" /> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}

      {needsLogin ? (
        <Paper sx={{ p: 2, mb: 3 }}>
          <Typography variant="h5" component="h2" gutterBottom>
            Owner login
          </Typography>
          <Box component="form" onSubmit={login} sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
            <TextField
              label="Owner token"
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              size="small"
            />
            <Button type="submit" variant="contained">
              Sign in
            </Button>
          </Box>
          {loginError ? <Alert severity="error" sx={{ mt: 2 }}>{loginError}</Alert> : null}
        </Paper>
      ) : null}

      {data ? (
        <>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 2, mb: 3 }}>
            {[
              { label: "Database", value: data.status.database },
              { label: "Documents", value: data.status.documents },
              { label: "Conversations", value: data.status.conversations },
              { label: "Migrations", value: data.status.migrations },
            ].map((metric) => (
              <Card key={metric.label}>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">
                    {metric.label}
                  </Typography>
                  <Typography variant="h5" component="p">
                    {metric.value}
                  </Typography>
                </CardContent>
              </Card>
            ))}
          </Box>

          <Paper sx={{ p: 2, mb: 3 }}>
            <Typography variant="h5" component="h2" gutterBottom>
              Documents
            </Typography>
            <TableContainer>
              <Table aria-label="Canonical Controller documents">
                <TableHead>
                  <TableRow>
                    <TableCell>Title</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell>Updated</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.documents.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3}>No documents initialized yet.</TableCell>
                    </TableRow>
                  ) : (
                    data.documents.map((document) => (
                      <TableRow key={document.id}>
                        <TableCell>{document.title}</TableCell>
                        <TableCell>
                          <Chip label={document.pageType} size="small" />
                        </TableCell>
                        <TableCell>{formatDate(document.updatedAt)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>

          <Paper sx={{ p: 2 }}>
            <Typography variant="h5" component="h2" gutterBottom>
              Conversations
            </Typography>
            <TableContainer>
              <Table aria-label="Canonical Controller conversations">
                <TableHead>
                  <TableRow>
                    <TableCell>Title</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell>Updated</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.conversations.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3}>No conversations initialized yet.</TableCell>
                    </TableRow>
                  ) : (
                    data.conversations.map((conversation) => (
                      <TableRow key={conversation.id}>
                        <TableCell>{conversation.title}</TableCell>
                        <TableCell>
                          <Chip label={conversation.conversationType} size="small" />
                        </TableCell>
                        <TableCell>{formatDate(conversation.updatedAt)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        </>
      ) : null}
    </Container>
  );
}
