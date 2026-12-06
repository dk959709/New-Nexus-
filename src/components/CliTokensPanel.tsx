import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Key, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { copyToClipboard } from '@/lib/clipboard';

interface CliTokenItem {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export function CliTokensPanel() {
  const [tokens, setTokens] = useState<CliTokenItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [adminPinRequired, setAdminPinRequired] = useState(false);
  const [adminPin, setAdminPin] = useState('');
  const [envTokenConfigured, setEnvTokenConfigured] = useState(false);
  const [tokenName, setTokenName] = useState('AGY / OpenCode');
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'token' | 'mcp' | null>(null);
  const [browserSyncToken, setBrowserSyncToken] = useState<string>(() => localStorage.getItem('nexus_cli_sync_token') || '');
  const [syncSaved, setSyncSaved] = useState(false);

  const buildHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminPin.trim()) {
      h['x-nexus-admin-pin'] = adminPin.trim();
    }
    return h;
  }, [adminPin]);

  const fetchTokens = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/cli/tokens', { headers: buildHeaders() });
      const data = await res.json();
      if (res.status === 401 && data?.adminPinRequired) {
        setAdminPinRequired(true);
        setTokens([]);
        setErrorMsg('Enter NEXUS_ADMIN_PIN to view or manage CLI tokens.');
        return;
      }
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setAdminPinRequired(Boolean(data?.adminPinRequired));
      setEnvTokenConfigured(Boolean(data?.envTokenConfigured));
      setTokens(Array.isArray(data?.tokens) ? data.tokens : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load CLI tokens');
    } finally {
      setLoading(false);
    }
  }, [buildHeaders]);

  useEffect(() => {
    void fetchTokens();
  }, [fetchTokens]);

  const handleGenerate = async () => {
    setLoading(true);
    setErrorMsg(null);
    setNewRawToken(null);
    try {
      const res = await fetch('/api/cli/tokens', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({ name: tokenName.trim() || 'Nexus CLI / MCP' }),
      });
      const data = await res.json();
      if (res.status === 401 && data?.adminPinRequired) {
        setAdminPinRequired(true);
        setErrorMsg('Enter NEXUS_ADMIN_PIN first.');
        return;
      }
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setNewRawToken(data.token || null);
      if (data.token) {
        localStorage.setItem('nexus_cli_sync_token', data.token);
        setBrowserSyncToken(data.token);
      }
      if (data.entry) {
        setTokens((prev) => [data.entry, ...prev]);
      } else {
        await fetchTokens();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate token');
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/cli/tokens/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: buildHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setTokens((prev) => prev.filter((t) => t.id !== id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke token');
    } finally {
      setLoading(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://new-nexus.onrender.com';
  const mcpSnippet = newRawToken
    ? JSON.stringify(
        {
          mcpServers: {
            nexus: {
              command: 'python3',
              args: ['/data/user/0/ai.antigem/files/home/.gemini/scripts/nexus_mcp_server.py'],
              env: {
                NEXUS_URL: origin,
                NEXUS_CLI_TOKEN: newRawToken,
              },
            },
          },
        },
        null,
        2,
      )
    : '';

  return (
    <section
      style={{
        background: 'linear-gradient(135deg, rgba(14,31,39,0.75) 0%, rgba(20,24,48,0.75) 100%)',
        border: '1px solid var(--line)',
        borderRadius: '10px',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '15px', margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Key size={16} color="#34d399" /> Nexus CLI &amp; MCP Access Tokens
          </h2>
          <p style={{ color: 'var(--muted)', fontSize: '12px', margin: 0 }}>
            Generate or revoke <code style={{ color: '#6ee7b7' }}>nxcli_...</code> tokens for AGY, OpenCode, Claude Code, and <code>curl</code>.
            {envTokenConfigured && ' (Master NEXUS_CLI_TOKEN env var is also active.)'}
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          onClick={() => void fetchTokens()}
          disabled={loading}
          style={{ fontSize: '12px', padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {adminPinRequired && (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="password"
            placeholder="Enter NEXUS_ADMIN_PIN"
            value={adminPin}
            onChange={(e) => setAdminPin(e.target.value)}
            style={{
              flex: '1 1 200px',
              padding: '8px 10px',
              borderRadius: '6px',
              border: '1px solid var(--line)',
              background: 'rgba(10,14,24,0.8)',
              color: '#e2e8f0',
              fontSize: '12px',
            }}
          />
          <button
            type="button"
            className="secondary-button"
            onClick={() => void fetchTokens()}
            style={{ fontSize: '12px', padding: '8px 12px' }}
          >
            Unlock
          </button>
        </div>
      )}

      {!adminPinRequired && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 10px',
            borderRadius: '6px',
            background: 'rgba(250,204,21,0.08)',
            border: '1px solid rgba(250,204,21,0.28)',
            color: '#fde68a',
            fontSize: '11px',
          }}
        >
          <ShieldAlert size={14} style={{ flexShrink: 0 }} />
          <span>
            Tip: Set <code>NEXUS_ADMIN_PIN</code> in Render Environment Variables so only you can generate or revoke tokens here.
          </span>
        </div>
      )}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <input
          type="text"
          placeholder="Token label (e.g. AGY Phone)"
          value={tokenName}
          onChange={(e) => setTokenName(e.target.value)}
          style={{
            flex: '1 1 200px',
            padding: '8px 10px',
            borderRadius: '6px',
            border: '1px solid var(--line)',
            background: 'rgba(10,14,24,0.8)',
            color: '#e2e8f0',
            fontSize: '12px',
          }}
        />
        <button
          type="button"
          className="primary-button"
          onClick={() => void handleGenerate()}
          disabled={loading}
          style={{ fontSize: '12px', padding: '8px 14px', display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <Plus size={14} /> Generate Token
        </button>
      </div>

      {errorMsg && (
        <div style={{ color: '#fca5a5', fontSize: '12px', padding: '8px 10px', borderRadius: '6px', background: 'rgba(239,68,68,0.12)' }}>
          {errorMsg}
        </div>
      )}

      {newRawToken && (
        <div
          style={{
            padding: '12px',
            borderRadius: '8px',
            background: 'rgba(16,185,129,0.12)',
            border: '1px solid rgba(16,185,129,0.4)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ fontSize: '12px', fontWeight: 600, color: '#6ee7b7' }}>
            New token created (shown once — copy it now):
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <code style={{ fontSize: '11px', color: '#ecfdf5', wordBreak: 'break-all', flex: 1 }}>{newRawToken}</code>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                void copyToClipboard(newRawToken);
                setCopiedKey('token');
                setTimeout(() => setCopiedKey(null), 2000);
              }}
              style={{ fontSize: '11px', padding: '5px 10px', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              {copiedKey === 'token' ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
              {copiedKey === 'token' ? 'Copied' : 'Copy Token'}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                void copyToClipboard(mcpSnippet);
                setCopiedKey('mcp');
                setTimeout(() => setCopiedKey(null), 2000);
              }}
              style={{ fontSize: '11px', padding: '5px 10px', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              {copiedKey === 'mcp' ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
              {copiedKey === 'mcp' ? 'Copied' : 'Copy MCP JSON'}
            </button>
          </div>
        </div>
      )}

      <div
        style={{
          padding: '10px 12px',
          borderRadius: '8px',
          background: 'rgba(10,14,24,0.55)',
          border: '1px solid var(--line)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <div style={{ fontSize: '12px', fontWeight: 600, color: '#cbd5e1' }}>
          Browser Gallery Sync Token (Private to this browser)
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="password"
            placeholder="Paste nxcli_... token to sync MCP images into this browser"
            value={browserSyncToken}
            onChange={(e) => setBrowserSyncToken(e.target.value)}
            style={{
              flex: '1 1 200px',
              padding: '7px 10px',
              borderRadius: '6px',
              border: '1px solid var(--line)',
              background: 'rgba(10,14,24,0.8)',
              color: '#e2e8f0',
              fontSize: '12px',
            }}
          />
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              const trimmed = browserSyncToken.trim();
              if (trimmed) localStorage.setItem('nexus_cli_sync_token', trimmed);
              else localStorage.removeItem('nexus_cli_sync_token');
              setSyncSaved(true);
              setTimeout(() => setSyncSaved(false), 2000);
            }}
            style={{ fontSize: '12px', padding: '7px 12px' }}
          >
            {syncSaved ? 'Saved' : 'Save Sync Token'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {tokens.length === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: '12px' }}>
            No generated tokens yet. Click <strong>Generate Token</strong> to create one.
          </div>
        ) : (
          tokens.map((t) => (
            <div
              key={t.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'rgba(10,14,24,0.65)',
                border: '1px solid var(--line)',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#e2e8f0' }}>{t.name}</div>
                <div style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'monospace' }}>
                  {t.prefix} • Created {new Date(t.createdAt).toLocaleDateString()}
                  {t.lastUsedAt ? ` • Last used ${new Date(t.lastUsedAt).toLocaleString()}` : ' • Never used'}
                </div>
              </div>
              <button
                type="button"
                className="danger-button"
                onClick={() => void handleRevoke(t.id)}
                disabled={loading}
                style={{ fontSize: '11px', padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '4px' }}
              >
                <Trash2 size={12} /> Revoke
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
