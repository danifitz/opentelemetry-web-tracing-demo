# OpenTelemetry Demo with Grafana Cloud

A complete demo application showcasing end-to-end distributed tracing with OpenTelemetry, featuring a frontend and backend fully instrumented with automatic OTEL instrumentation, sending traces to Grafana Cloud via Grafana Alloy.

## Architecture

```
┌─────────────┐         ┌─────────────┐         ┌─────────────┐         ┌─────────────────┐
│   Browser   │────────▶│   Frontend  │────────▶│   Backend   │────────▶│  Grafana Alloy  │
│             │         │   (Nginx)   │         │  (Node.js)  │         │  (OTEL Collector)│
│   OTEL JS   │         │             │         │  Auto OTEL  │         │                 │
└─────────────┘         └─────────────┘         └─────────────┘         └─────────────────┘
      │                        │                        │                         │
      │                        │                        │                         │
      └────────────────────────┴────────────────────────┴─────────────────────────┘
                                                                                   │
                                                                                   ▼
                                                                          ┌─────────────────┐
                                                                          │  Grafana Cloud  │
                                                                          │   (Tempo)       │
                                                                          └─────────────────┘
```

## Components

### Frontend
- **Technology**: HTML/JavaScript with OpenTelemetry Browser SDK
- **Instrumentation**: Automatic tracing for fetch, XHR, document load, user interactions
- **Custom spans**: Order submission flow
- **Port**: 8080

### Backend
- **Technology**: Node.js/Express
- **Instrumentation**: Automatic tracing via `@opentelemetry/auto-instrumentations-node`
- **Custom spans**: Order validation and processing
- **Port**: 3000

### Grafana Alloy
- **Purpose**: OpenTelemetry collector that receives, processes, and exports traces
- **Receives**: OTLP traces from frontend and backend
- **Exports**: OTLP traces to Grafana Cloud
- **Ports**:
  - 4318 (OTLP HTTP)
  - 4317 (OTLP gRPC)
  - 12345 (Alloy UI)

## Key Design Decisions

### 1. Automatic Instrumentation
- **Backend**: Using `@opentelemetry/auto-instrumentations-node` for zero-code instrumentation
- **Frontend**: Using browser-specific instrumentations for fetch, XHR, document load, and user interactions
- **Why**: Reduces manual instrumentation code and ensures consistent trace capture

### 2. Trace Context Propagation
- **Method**: W3C Trace Context standard
- **Flow**: Browser → Frontend → Backend (spans linked into single trace)
- **Why**: Industry standard, supported by all OTEL implementations

### 3. CORS Proxy Pattern
- **Issue**: Browsers cannot send directly to OTLP collector due to CORS
- **Solution**: Nginx proxies `/otlp/*` requests to Alloy
- **Why**: Avoids CORS preflight issues, simplifies frontend configuration

### 4. Grafana Alloy vs OTel Collector
- **Choice**: Grafana Alloy (Grafana's OTEL Collector distribution)
- **Why**: Native Grafana Cloud integration, simpler configuration, better DX for Grafana users

### 5. Batching Strategy
- **Backend**: BatchSpanProcessor with 100 span queue, 500ms delay
- **Frontend**: BatchSpanProcessor with 100 span queue, 500ms delay
- **Alloy**: Batch processor with 100 spans, 10s timeout
- **Why**: Reduces network overhead and improves performance

## Prerequisites

- Docker and Docker Compose
- Grafana Cloud account (free tier available)
- Grafana Cloud API credentials

## Setup Instructions

### 1. Get Grafana Cloud Credentials

1. Sign up for Grafana Cloud: https://grafana.com/auth/sign-up/create-user
2. Get your OTLP endpoint:
   - Go to your Grafana Cloud portal
   - Navigate to "Connections" → "Add new connection" → "OpenTelemetry"
   - Copy your OTLP endpoint (format: `https://otlp-gateway-{region}.grafana.net/otlp`)
3. Get your Instance ID:
   - In Grafana Cloud portal, go to "Details"
   - Copy the numeric Instance ID
4. Create an API token:
   - Go to https://grafana.com/profile/api-keys
   - Click "Create API Key"
   - Name: "OTEL Demo"
   - Role: Select permissions `MetricsPublisher` and `TracesPublisher`
   - Click "Create"
   - Copy the token immediately (you won't see it again)

### 2. Configure Environment Variables

Copy the example environment file and fill in your credentials:

```bash
cp .env.example .env
```

Edit `.env` and add your credentials:

```env
GRAFANA_CLOUD_OTLP_ENDPOINT=https://otlp-gateway-prod-us-east-0.grafana.net/otlp
GRAFANA_CLOUD_INSTANCE_ID=123456
GRAFANA_CLOUD_API_TOKEN=glc_eyJrIjoiYWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoiLCJuIjoiT1RFTCBEZW1vIiwiaWQiOjEyMzQ1Nn0=
```

### 3. Build and Run

```bash
# Build and start all services
docker-compose up --build

# Or run in detached mode
docker-compose up --build -d
```

### 4. Access the Application

- **Frontend**: http://localhost:8080
- **Backend API**: http://localhost:3000
- **Alloy UI**: http://localhost:12345

### 5. Generate Traces

1. Open http://localhost:8080 in your browser
2. Fill in the order form
3. Click "Order Now"
4. The request will be traced end-to-end from browser → backend → Grafana Cloud

### 6. View Traces in Grafana

1. Go to your Grafana Cloud instance
2. Navigate to "Explore" → Select "Tempo" data source
3. Search for traces by:
   - Service name: `order-frontend` or `order-backend`
   - Operation name: `submitOrder` or `POST /api/orders`
   - Time range: Last 15 minutes

You should see distributed traces showing:
- Browser span (submitOrder)
- Fetch API span
- Backend HTTP span
- Validation span
- Processing span

## Project Structure

```
.
├── backend/
│   ├── package.json          # Dependencies for backend
│   ├── tracing.js             # OTEL auto-instrumentation config
│   ├── server.js              # Express API with custom spans
│   └── Dockerfile             # Backend container
├── frontend/
│   ├── index.html             # UI with order form
│   ├── tracing.js             # OTEL browser instrumentation
│   ├── app.js                 # Application logic with custom spans
│   ├── nginx.conf             # Nginx config with OTLP proxy
│   └── Dockerfile             # Frontend container
├── alloy/
│   └── config.alloy           # Grafana Alloy OTEL collector config
├── docker-compose.yml         # Orchestrates all services
├── .env.example               # Template for credentials
└── README.md                  # This file
```

## Tracing Details

### Frontend Spans
- **DocumentLoad**: Page load performance
- **submitOrder**: Custom span for order submission
- **fetch POST**: Automatic span for API call
- **User interactions**: Click events

### Backend Spans
- **HTTP POST /api/orders**: Automatic span from Express instrumentation
- **validateOrder**: Custom span for order validation
- **processOrder**: Custom span for order processing

### Trace Attributes
- Service name, version, environment
- HTTP method, route, status code
- Order details (item, quantity, customer)
- Order ID
- Error details (if applicable)

## Troubleshooting

### Traces Not Appearing in Grafana Cloud

1. Check Alloy logs:
   ```bash
   docker-compose logs alloy
   ```
   Look for authentication errors or connection issues

2. Verify credentials in `.env` file

3. Check Alloy UI at http://localhost:12345 for component status

4. Verify backend is sending traces:
   ```bash
   docker-compose logs backend
   ```
   Should see "OpenTelemetry tracing initialized"

5. Check frontend browser console for errors

### CORS Errors

If you see CORS errors in the browser console:
- Ensure nginx is running: `docker-compose ps frontend`
- Check nginx logs: `docker-compose logs frontend`
- Verify nginx.conf has correct CORS headers

### Connection Refused Errors

If services can't connect to each other:
- Check all services are running: `docker-compose ps`
- Verify network: `docker network ls | grep otel-demo`
- Restart services: `docker-compose restart`

## Stopping the Demo

```bash
# Stop services
docker-compose down

# Stop and remove volumes
docker-compose down -v
```

## Next Steps

- **Add metrics**: Extend with OTEL metrics for counters, gauges, histograms
- **Add logs**: Integrate OTEL logging for unified observability
- **Add more services**: Create additional microservices to see complex distributed traces
- **Custom instrumentation**: Add more business-specific spans and attributes
- **Sampling**: Configure sampling strategies for high-volume production scenarios
- **Resource detection**: Add cloud provider resource detection

## References

- [OpenTelemetry JavaScript](https://opentelemetry.io/docs/instrumentation/js/)
- [OpenTelemetry Node.js Auto-Instrumentation](https://github.com/open-telemetry/opentelemetry-js-contrib/tree/main/metapackages/auto-instrumentations-node)
- [Grafana Alloy Documentation](https://grafana.com/docs/alloy/latest/)
- [Grafana Cloud OTLP](https://grafana.com/docs/grafana-cloud/monitor-infrastructure/otlp/)
- [W3C Trace Context](https://www.w3.org/TR/trace-context/)

## License

MIT - Feel free to use this demo for learning and development purposes.
