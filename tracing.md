# How Browser Spans Reach Grafana Cloud

This document explains the complete path that browser-generated OpenTelemetry spans take to reach Grafana Cloud, including the architectural decisions and rationale behind the design.

## High-Level Flow

```
Browser OTEL SDK → Nginx Proxy → Grafana Alloy → Grafana Cloud
```

## Step-by-Step Journey

### 1. Browser Generates Spans

The OpenTelemetry Browser SDK running in the user's browser creates spans for:
- User interactions (button clicks, form submissions)
- Fetch API calls
- XMLHttpRequest calls
- Document load performance
- Custom application spans

**Configuration** (frontend/tracing.js:42-44):
```javascript
const exporter = new OTLPTraceExporter({
  url: '/otlp/v1/traces', // Relative URL to same origin
});
```

**Key Decision**: Using a relative URL (`/otlp/v1/traces`) instead of an absolute URL
- **Why**: Keeps the request on the same origin as the frontend
- **Benefit**: Avoids browser CORS restrictions
- **Result**: Browser treats this as a same-origin request

### 2. Browser Sends POST Request

When spans are ready to be exported (batched by the BatchSpanProcessor), the browser sends:

```http
POST http://localhost:8080/otlp/v1/traces HTTP/1.1
Content-Type: application/json
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
tracestate: ...

[OTLP JSON payload with spans]
```

**Important Headers**:
- `Content-Type: application/json`: OTLP format
- `traceparent`: W3C Trace Context for linking spans
- `tracestate`: Additional trace state information

### 3. Nginx Receives and Proxies the Request

The nginx server serving the frontend intercepts this request and proxies it to Grafana Alloy.

**Configuration** (frontend/nginx.conf:21-42):
```nginx
# Proxy OTLP traces from browser to Grafana Alloy
# This solves CORS issues with browser-to-collector communication
location /otlp/ {
    # Forward to Grafana Alloy OTLP HTTP receiver
    proxy_pass http://alloy:4318/;

    # CORS headers for browser requests
    add_header 'Access-Control-Allow-Origin' '*' always;
    add_header 'Access-Control-Allow-Methods' 'POST, OPTIONS' always;
    add_header 'Access-Control-Allow-Headers' 'Content-Type, traceparent, tracestate' always;
    add_header 'Access-Control-Max-Age' 1728000 always;

    # Handle preflight requests
    if ($request_method = 'OPTIONS') {
        return 204;
    }

    # Proxy headers
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

**What Happens**:
1. Nginx receives `POST /otlp/v1/traces` on port 80
2. Strips `/otlp` prefix and proxies to `http://alloy:4318/v1/traces`
3. Adds CORS headers to the response
4. Handles OPTIONS preflight requests automatically
5. Forwards trace context headers (`traceparent`, `tracestate`)

**Docker Network**:
- `http://alloy:4318` resolves via Docker's internal DNS
- The `otel-demo-network` bridge network connects frontend and alloy containers
- This is NOT accessible from the host machine or browser directly

### 4. Grafana Alloy Receives Traces

Alloy's OTLP receiver accepts the traces on port 4318.

**Configuration** (alloy/config.alloy:20-24):
```hcl
otelcol.receiver.otlp "default" {
  http {
    endpoint = "0.0.0.0:4318"  // Listening for OTLP/HTTP
  }

  output {
    traces = [otelcol.processor.batch.default.input]
  }
}
```

**Processing Pipeline**:
```
OTLP Receiver → Batch Processor → OTLP Exporter
```

### 5. Alloy Batches the Traces

The batch processor collects spans before sending to reduce network overhead.

**Configuration** (alloy/config.alloy:35-43):
```hcl
otelcol.processor.batch "default" {
  send_batch_size = 100
  timeout = "10s"

  output {
    traces = [otelcol.exporter.otlp.grafana_cloud.input]
  }
}
```

**Batching Strategy**:
- Collects up to 100 spans before sending
- OR sends after 10 seconds (whichever comes first)
- **Why**: Reduces number of HTTP requests to Grafana Cloud
- **Trade-off**: Slight delay (max 10s) vs. reduced costs and better performance

### 6. Alloy Exports to Grafana Cloud

Finally, Alloy sends the batched traces to Grafana Cloud's OTLP endpoint.

**Configuration** (alloy/config.alloy:49-58):
```hcl
otelcol.exporter.otlp "grafana_cloud" {
  client {
    endpoint = env("GRAFANA_CLOUD_OTLP_ENDPOINT")
    auth = otelcol.auth.basic.grafana_cloud.handler
  }
}

otelcol.auth.basic "grafana_cloud" {
  username = env("GRAFANA_CLOUD_INSTANCE_ID")
  password = env("GRAFANA_CLOUD_API_TOKEN")
}
```

**Request to Grafana Cloud**:
```http
POST https://otlp-gateway-prod-us-east-0.grafana.net/otlp/v1/traces HTTP/1.1
Authorization: Basic <base64(instance_id:api_token)>
Content-Type: application/x-protobuf

[OTLP protobuf payload]
```

**Authentication**:
- Uses HTTP Basic Auth
- Username: Your Grafana Cloud instance ID
- Password: Your Grafana Cloud API token
- Required permissions: `TracesPublisher`

### 7. Grafana Cloud Stores and Indexes

Grafana Cloud's Tempo service:
1. Receives the OTLP traces
2. Validates authentication
3. Stores spans in object storage (S3/GCS)
4. Indexes trace IDs and attributes for searching
5. Makes traces available via Grafana UI and API

## Why the Nginx Proxy Pattern?

### The CORS Problem

Browsers enforce the Same-Origin Policy, which blocks requests to different origins unless the server explicitly allows it via CORS headers.

**What is a "different origin"?**
- Different protocol: `http://` vs `https://`
- Different hostname: `localhost` vs `alloy`
- Different port: `:8080` vs `:4318`

**The Issue**:
```javascript
// This would be blocked by CORS:
const exporter = new OTLPTraceExporter({
  url: 'http://alloy:4318/v1/traces'  // Different origin!
});
```

**Why it fails**:
1. Browser sends OPTIONS preflight request to `http://alloy:4318`
2. Alloy doesn't respond with proper CORS headers
3. Browser blocks the actual POST request
4. No traces are sent

### The Nginx Solution

By using nginx as a same-origin proxy:

```javascript
// This works - same origin:
const exporter = new OTLPTraceExporter({
  url: '/otlp/v1/traces'  // Same origin as the page!
});
```

**Benefits**:
1. ✅ No CORS issues - browser sees same-origin request
2. ✅ Nginx handles CORS headers properly for the response
3. ✅ Nginx can handle OPTIONS preflight requests
4. ✅ Clean separation: frontend serves UI, proxies telemetry
5. ✅ Works in all browsers without special configuration

### Alternative Approaches

In different architectures, you might use:

#### 1. **CORS-Enabled Collector Endpoint**
Configure Alloy/Collector to respond with CORS headers:
```hcl
otelcol.receiver.otlp "default" {
  http {
    endpoint = "0.0.0.0:4318"
    cors {
      allowed_origins = ["*"]
      allowed_headers = ["*"]
    }
  }
}
```
**Pros**: Direct browser → collector communication
**Cons**: Requires collector configuration, exposes collector publicly

#### 2. **Backend API Proxy**
Send traces through your application backend:
```javascript
// Browser sends to backend API
const exporter = new OTLPTraceExporter({
  url: 'http://localhost:3000/telemetry/traces'
});

// Backend API forwards to collector
app.post('/telemetry/traces', (req, res) => {
  // Forward to Alloy
});
```
**Pros**: Full control, can add authentication/filtering
**Cons**: Adds load to application server, more complex

#### 3. **CDN/Edge Function Proxy**
Use a CDN edge function (Cloudflare Workers, Fastly, etc.):
```javascript
const exporter = new OTLPTraceExporter({
  url: 'https://telemetry.mycdn.com/v1/traces'
});
```
**Pros**: Globally distributed, low latency, handles CORS
**Cons**: Requires CDN setup, additional cost

#### 4. **Public Collector with CORS**
Deploy collector with public endpoint:
```javascript
const exporter = new OTLPTraceExporter({
  url: 'https://collector.example.com/v1/traces'
});
```
**Pros**: Simple browser configuration
**Cons**: Security concerns, need authentication, rate limiting

### Why Nginx Proxy is Best for This Demo

For this containerized demo, the nginx proxy pattern is ideal because:
1. ✅ **Simple setup**: One nginx.conf file
2. ✅ **No external dependencies**: Everything runs locally
3. ✅ **Production-like**: Similar to reverse proxy patterns in production
4. ✅ **Educational**: Demonstrates CORS solutions
5. ✅ **Secure**: No public exposure of Alloy

## Complete Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│ Browser (http://localhost:8080)                                 │
│                                                                  │
│  1. User clicks "Order Now"                                     │
│  2. OTEL SDK creates spans                                      │
│  3. BatchSpanProcessor batches spans                            │
│  4. OTLPTraceExporter sends POST /otlp/v1/traces                │
│                                                                  │
└────────────────────┬────────────────────────────────────────────┘
                     │ POST /otlp/v1/traces
                     │ Content-Type: application/json
                     │ traceparent: 00-{trace-id}-{span-id}-01
                     ▼
┌─────────────────────────────────────────────────────────────────┐
│ Nginx (port 80 in frontend container)                           │
│                                                                  │
│  1. Receives POST /otlp/v1/traces                               │
│  2. Matches location /otlp/ rule                                │
│  3. Proxies to http://alloy:4318/v1/traces                      │
│  4. Adds CORS headers to response                               │
│                                                                  │
└────────────────────┬────────────────────────────────────────────┘
                     │ POST http://alloy:4318/v1/traces
                     │ (Docker network)
                     ▼
┌─────────────────────────────────────────────────────────────────┐
│ Grafana Alloy (port 4318)                                       │
│                                                                  │
│  1. OTLP Receiver accepts traces                                │
│  2. Batch Processor collects 100 spans or 10s                   │
│  3. OTLP Exporter prepares for Grafana Cloud                    │
│                                                                  │
└────────────────────┬────────────────────────────────────────────┘
                     │ POST https://otlp-gateway.grafana.net/otlp/v1/traces
                     │ Authorization: Basic {base64(id:token)}
                     ▼
┌─────────────────────────────────────────────────────────────────┐
│ Grafana Cloud (Tempo)                                           │
│                                                                  │
│  1. Validates authentication                                    │
│  2. Stores spans in object storage                              │
│  3. Indexes for querying                                        │
│  4. Makes available in Grafana UI                               │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## Backend Traces Flow (For Comparison)

The backend takes a simpler path since it's not subject to browser CORS restrictions:

```
Backend OTEL SDK → Alloy (direct) → Grafana Cloud
```

**Backend Configuration** (backend/tracing.js:19-21):
```javascript
const traceExporter = new OTLPTraceExporter({
  url: 'http://alloy:4318/v1/traces',  // Direct connection OK
});
```

**Why no proxy needed?**
- Backend runs in same Docker network as Alloy
- No browser CORS restrictions
- Server-to-server communication

## Trace Context Propagation

Both frontend and backend traces are linked into a single distributed trace via W3C Trace Context headers.

**Flow**:
1. Browser creates root span with trace ID `abc123`
2. Browser makes fetch request to backend API
3. FetchInstrumentation adds `traceparent: 00-abc123-...` header
4. Backend receives request with traceparent header
5. Backend OTEL SDK extracts trace context
6. Backend creates child spans with same trace ID `abc123`
7. Both sets of spans sent to Grafana Cloud
8. Grafana links them by matching trace ID

**Result**: Single distributed trace showing browser → backend → validation → processing

## Debugging the Flow

### Check if Browser is Sending Traces

Open browser DevTools → Network tab:
- Look for POST to `/otlp/v1/traces`
- Should return 200 OK
- Check Request Payload for OTLP JSON

### Check if Nginx is Proxying

```bash
docker-compose logs frontend
```
Look for access logs showing POST /otlp/v1/traces

### Check if Alloy is Receiving

```bash
docker-compose logs alloy
```
Look for receiver activity and batch processing

### Check Alloy UI

Open http://localhost:12345
- View component status
- Check exporter metrics
- Verify connection to Grafana Cloud

### Check if Grafana Cloud is Receiving

In Grafana Cloud UI:
- Navigate to Explore → Tempo
- Search for service: `order-frontend`
- Look for recent traces (last 15 minutes)

## Performance Considerations

### Batching

Both browser and backend use batching to reduce network overhead:
- **Browser**: 10 spans per batch, 500ms timeout
- **Backend**: 100 spans per batch, 500ms timeout
- **Alloy**: 100 spans per batch, 10s timeout

**Total latency**: Up to ~11 seconds from span creation to Grafana Cloud

### Payload Size

- Average span: ~1-2KB JSON
- Batch of 100 spans: ~100-200KB
- Compressed with gzip: ~20-40KB

### Network Hops

Browser trace path has 4 hops:
1. Browser → Nginx (localhost)
2. Nginx → Alloy (Docker network)
3. Alloy → Grafana Cloud (internet)
4. Total: ~3 network boundaries

Backend trace path has 3 hops:
1. Backend → Alloy (Docker network)
2. Alloy → Grafana Cloud (internet)
3. Total: ~2 network boundaries

## Security Considerations

### Authentication

Only Alloy → Grafana Cloud is authenticated:
- Uses HTTP Basic Auth
- Credentials stored in environment variables
- Never exposed to browser

### Sensitive Data

Be careful not to include sensitive data in spans:
- Don't add passwords, tokens, PII in span attributes
- Use OTEL's attribute limits to prevent large payloads
- Consider data sanitization processors in Alloy

### Network Security

In production:
- Use HTTPS for all external communications
- Implement authentication on nginx proxy
- Rate limit the /otlp/ endpoint
- Consider using API keys for browser clients

## Summary

The browser spans journey involves:
1. **Browser SDK** exports to same-origin `/otlp/v1/traces`
2. **Nginx proxy** forwards to Alloy, handles CORS
3. **Grafana Alloy** receives, batches, and exports
4. **Grafana Cloud** stores and indexes for querying

This architecture solves browser CORS restrictions while maintaining security and performance. The nginx proxy pattern is production-grade and commonly used in real-world deployments.
