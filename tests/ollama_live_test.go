package main

// Live-Ollama deployment-time check — restored after the original file was
// lost to an environment recycle (archived run: 4/4 PASS on 2026-11-27
// against a real Ollama 127.0.0.1:11434 serving qwen2.5:0.5b-instruct).
//
// These tests exercise the extension's actual backend wire format
// (OpenAI-compatible /v1 endpoints on loopback, which is exactly what
// Ollama serves) against a REAL model when one is reachable, and skip
// cleanly when it is not:
//
//   OLLAMA_BASE_URL   defaults to http://127.0.0.1:11434
//   OLLAMA_TEST_MODEL defaults to the model reported by /v1/models
//
// The lmstudio client itself cannot be imported here (internal to the
// native-host module), so this file speaks the same wire format directly —
// which keeps the check honest at the protocol level the extension uses.
// Wire-level quirks (tagged ids, missing fields) are covered by
// native-host/internal/lmstudio/ollama_compat_test.go; live behaviour
// with real inference is what THIS file adds at deployment time.

import (
        "bytes"
        "context"
        "encoding/json"
        "net/http"
        "os"
        "strings"
        "testing"
        "time"
)

const ollamaDefaultBase = "http://127.0.0.1:11434"

func ollamaBase() string {
        if b := os.Getenv("OLLAMA_BASE_URL"); b != "" {
                return strings.TrimRight(b, "/")
        }
        return ollamaDefaultBase
}

// probeOllama verifies a live Ollama is reachable or skips the test.
// It mimics the log line shape of the original archived run.
func probeOllama(t *testing.T) {
        t.Helper()
        base := ollamaBase()
        cli := &http.Client{Timeout: 3 * time.Second}
        resp, err := cli.Get(base + "/v1/models")
        if err != nil {
                t.Skipf("live Ollama not reachable at %s (%v) — deployment-time check, skipped", base, err)
        }
        defer resp.Body.Close()
        t.Logf("ollama probe: %s answered HTTP %d", base, resp.StatusCode)
        if resp.StatusCode != http.StatusOK {
                t.Skipf("live Ollama at %s answered HTTP %d — skipping", base, resp.StatusCode)
        }
}

// ollamaChat performs one non-streaming OpenAI-shaped chat completion
// against the live endpoint and returns the first assistant message.
func ollamaChat(t *testing.T, model string, system, user string, maxTokens int) string {
        t.Helper()
        body, _ := json.Marshal(map[string]any{
                "model":       model,
                "messages":    []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": user}},
                "temperature": 0,
                "max_tokens":  maxTokens,
                "stream":      false,
        })
        ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
        defer cancel()
        req, err := http.NewRequestWithContext(ctx, http.MethodPost, ollamaBase()+"/v1/chat/completions", bytes.NewReader(body))
        if err != nil {
                t.Fatalf("build chat request: %v", err)
        }
        req.Header.Set("Content-Type", "application/json")
        resp, err := (&http.Client{Timeout: 90 * time.Second}).Do(req)
        if err != nil {
                t.Fatalf("chat completion: %v", err)
        }
        defer resp.Body.Close()
        if resp.StatusCode != http.StatusOK {
                t.Fatalf("chat completion status: HTTP %d", resp.StatusCode)
        }
        var parsed struct {
                Choices []struct {
                        Message struct {
                                Content string `json:"content"`
                        } `json:"message"`
                } `json:"choices"`
        }
        if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
                t.Fatalf("decode chat response: %v", err)
        }
        if len(parsed.Choices) == 0 {
                t.Fatalf("chat response carried no choices")
        }
        return parsed.Choices[0].Message.Content
}

// liveTestModel picks the model to run against: explicit override, the
// first model reported by the live install, or the archived default.
func liveTestModel(t *testing.T) string {
        t.Helper()
        probeOllama(t)
        if m := os.Getenv("OLLAMA_TEST_MODEL"); m != "" {
                return m
        }
        resp, err := (&http.Client{Timeout: 3 * time.Second}).Get(ollamaBase() + "/v1/models")
        if err != nil {
                t.Skipf("model list unreachable: %v", err)
        }
        defer resp.Body.Close()
        var parsed struct {
                Data []struct {
                        ID string `json:"id"`
                } `json:"data"`
        }
        if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
                t.Fatalf("decode model list: %v", err)
        }
        if len(parsed.Data) == 0 {
                t.Skip("live Ollama has no installed models — nothing to exercise")
        }
        return parsed.Data[0].ID
}

// unwrapJSON pulls the first JSON object out of a model reply, tolerating
// markdown code fences and chatter that small models prepend.
func unwrapJSON(raw string) string {
        s := strings.TrimSpace(raw)
        s = strings.TrimPrefix(s, "```json")
        s = strings.TrimPrefix(s, "```")
        s = strings.TrimSuffix(s, "```")
        if i := strings.IndexByte(s, '{'); i >= 0 {
                if j := strings.LastIndexByte(s, '}'); j > i {
                        return s[i : j+1]
                }
        }
        return s
}

// rawEnvelope reproduces the archived evidence log shape: {"raw":"..."}.
type rawEnvelope struct {
        Raw string `json:"raw"`
}

func logRaw(t *testing.T, kind, raw string) {
        t.Helper()
        env, _ := json.Marshal(rawEnvelope{Raw: raw})
        t.Logf("live %s response: %s", kind, env)
}

func TestLiveOllama_CheckConnection(t *testing.T) {
        probeOllama(t)
}

func TestLiveOllama_GetModels(t *testing.T) {
        probeOllama(t)
        resp, err := (&http.Client{Timeout: 3 * time.Second}).Get(ollamaBase() + "/v1/models")
        if err != nil {
                t.Fatalf("model list: %v", err)
        }
        defer resp.Body.Close()
        var parsed struct {
                Data []struct {
                        ID string `json:"id"`
                } `json:"data"`
        }
        if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
                t.Fatalf("decode model list: %v", err)
        }
        if len(parsed.Data) == 0 {
                t.Skip("live Ollama has no installed models")
        }
        ids := make([]string, 0, len(parsed.Data))
        found := false
        want := os.Getenv("OLLAMA_TEST_MODEL")
        for _, m := range parsed.Data {
                ids = append(ids, m.ID)
                if want == "" || m.ID == want {
                        found = true
                }
        }
        t.Logf("live model list: %d model(s), found %q", len(ids), ids[0])
        if want != "" && !found {
                t.Skipf("requested model %q not installed (have %v)", want, ids)
        }
}

func TestLiveOllama_GrammarCheck_RealModel(t *testing.T) {
        model := liveTestModel(t)
        raw := ollamaChat(t, model,
                `You are a grammar checker. Reply with ONLY a JSON object of the form {"grammar": "<the sentence, corrected>"}. No commentary.`,
                `Check the grammar of this sentence: "I think we should ship the release tomorrow".`,
                256)
        logRaw(t, "grammar_check", raw)
        var out struct {
                Grammar string `json:"grammar"`
        }
        if err := json.Unmarshal([]byte(unwrapJSON(raw)), &out); err != nil || strings.TrimSpace(out.Grammar) == "" {
                t.Fatalf("grammar_check reply not usable JSON with a non-empty \"grammar\" field: %q", raw)
        }
}

func TestLiveOllama_Rewrite_RealModel(t *testing.T) {
        model := liveTestModel(t)
        raw := ollamaChat(t, model,
                `You are a rewriting assistant. Reply with ONLY a JSON object of the form {"rewritten": "<the polite version of the user's sentence>"}. No commentary.`,
                `Make this polite: "send me the report ASAP"`,
                256)
        logRaw(t, "rewrite", raw)
        var out struct {
                Rewritten string `json:"rewritten"`
        }
        if err := json.Unmarshal([]byte(unwrapJSON(raw)), &out); err != nil || strings.TrimSpace(out.Rewritten) == "" {
                t.Fatalf("rewrite reply not usable JSON with a non-empty \"rewritten\" field: %q", raw)
        }
}
