-- ============================================
-- API Capture Tool - Database Schema
-- ============================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Project: 調査対象のWebサービス
CREATE TABLE projects (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    base_url VARCHAR(1024) NOT NULL,
    description TEXT DEFAULT '',
    auth_config JSONB DEFAULT '{}',
    capture_filter JSONB DEFAULT '{
        "include_content_types": ["application/json", "text/xml", "application/xml"],
        "exclude_path_patterns": [".*\\.(js|css|png|jpg|jpeg|gif|svg|woff|woff2|ttf|ico)(\\?.*)?$"],
        "exclude_paths": [],
        "max_body_size_bytes": 524288
    }',
    path_normalize_rules JSONB DEFAULT '{
        "patterns": ["[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "\\d+"],
        "replacement": ":id"
    }',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Scenario: 業務シナリオ
CREATE TABLE scenarios (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    goal TEXT DEFAULT '',
    precondition TEXT DEFAULT '',
    expected_flow TEXT DEFAULT '',
    status VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft', 'in_progress', 'completed')),
    findings TEXT DEFAULT '',
    save_auth BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Session: キャプチャ実行
CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    scenario_id UUID NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'aborted')),
    memo TEXT DEFAULT '',
    started_at TIMESTAMPTZ DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    call_count INT DEFAULT 0
);

-- Endpoint: 発見されたAPI（正規化・集約）
CREATE TABLE endpoints (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    method VARCHAR(10) NOT NULL,
    path_pattern VARCHAR(1024) NOT NULL,
    description TEXT DEFAULT '',
    category VARCHAR(20) DEFAULT 'other' CHECK (category IN ('list', 'detail', 'create', 'update', 'delete', 'auth', 'master', 'other')),
    request_schema JSONB,
    response_schema JSONB,
    auth_requirement VARCHAR(20) DEFAULT 'unknown',
    call_count INT DEFAULT 0,
    first_seen TIMESTAMPTZ DEFAULT NOW(),
    last_seen TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(project_id, method, path_pattern)
);

-- CapturedCall: 個々のAPIコール
CREATE TABLE captured_calls (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    endpoint_id UUID REFERENCES endpoints(id),
    method VARCHAR(10) NOT NULL,
    url_path VARCHAR(2048) NOT NULL,
    query_params JSONB DEFAULT '{}',
    request_headers JSONB DEFAULT '{}',
    request_body JSONB,
    response_status INT,
    response_headers JSONB DEFAULT '{}',
    response_body_path VARCHAR(512),
    response_body_preview JSONB,
    response_size_bytes INT DEFAULT 0,
    duration_ms INT,
    page_url VARCHAR(2048) DEFAULT '',
    memo VARCHAR(500) DEFAULT '',
    captured_at TIMESTAMPTZ DEFAULT NOW()
);

-- EndpointParam: パラメータ定義
CREATE TABLE endpoint_params (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    endpoint_id UUID NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
    location VARCHAR(10) NOT NULL CHECK (location IN ('path', 'query', 'header', 'body')),
    name VARCHAR(255) NOT NULL,
    type VARCHAR(20) DEFAULT 'string',
    required BOOLEAN DEFAULT false,
    description TEXT DEFAULT '',
    example_values JSONB DEFAULT '[]'
);

-- AI分析結果
CREATE TABLE ai_analyses (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('endpoint', 'session', 'scenario', 'project')),
    target_id UUID NOT NULL,
    analysis_type VARCHAR(30) NOT NULL CHECK (analysis_type IN ('classify', 'schema', 'summarize', 'suggest', 'dependency', 'generate_spec')),
    prompt_snapshot TEXT,
    result JSONB,
    model VARCHAR(50) DEFAULT 'gemini-2.5-flash',
    input_tokens INT,
    output_tokens INT,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'rejected')),
    accepted BOOLEAN,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- AI提案
CREATE TABLE ai_suggestions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    type VARCHAR(30) NOT NULL CHECK (type IN ('next_scenario', 'missing_endpoint', 'ui_design', 'refactor')),
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    priority VARCHAR(10) DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dismissed')),
    context JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ドキュメントスナップショット
CREATE TABLE document_snapshots (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    type VARCHAR(20) NOT NULL CHECK (type IN ('openapi', 'mapping', 'markdown')),
    version INT NOT NULL DEFAULT 1,
    content TEXT NOT NULL,
    diff_from_prev TEXT,
    generated_by VARCHAR(10) DEFAULT 'ai' CHECK (generated_by IN ('ai', 'manual')),
    locked_sections JSONB DEFAULT '[]',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- インデックス
CREATE INDEX idx_scenarios_project ON scenarios(project_id);
CREATE INDEX idx_sessions_scenario ON sessions(scenario_id);
CREATE INDEX idx_captured_calls_session ON captured_calls(session_id);
CREATE INDEX idx_captured_calls_endpoint ON captured_calls(endpoint_id);
CREATE INDEX idx_captured_calls_captured_at ON captured_calls(captured_at);
CREATE INDEX idx_endpoints_project ON endpoints(project_id);
CREATE INDEX idx_ai_analyses_target ON ai_analyses(target_type, target_id);
CREATE INDEX idx_ai_suggestions_project ON ai_suggestions(project_id);
