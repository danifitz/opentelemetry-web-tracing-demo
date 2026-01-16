/**
 * OpenTelemetry Tracing Configuration for Backend
 *
 * This file configures automatic instrumentation for the Node.js backend.
 * Key decisions:
 * 1. Using NodeSDK for automatic instrumentation - captures all HTTP, database, and framework calls
 * 2. OTLP HTTP exporter - sends traces to Grafana Alloy in OTLP format
 * 3. Resource attributes identify this service in distributed traces
 * 4. Batch span processor - efficient batching of spans before export
 */

const { NodeSDK } = require('@opentelemetry/sdk-node');
const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node');
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
const { Resource } = require('@opentelemetry/resources');
const { SemanticResourceAttributes } = require('@opentelemetry/semantic-conventions');

// Configure the OTLP exporter to send traces to Grafana Alloy
// Alloy will be running on alloy:4318 in the Docker network
const traceExporter = new OTLPTraceExporter({
  url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://alloy:4318/v1/traces',
});

// Create resource attributes to identify this service
// These appear in Grafana and help correlate traces across services
const resource = Resource.default().merge(
  new Resource({
    [SemanticResourceAttributes.SERVICE_NAME]: process.env.OTEL_SERVICE_NAME || 'order-backend',
    [SemanticResourceAttributes.SERVICE_VERSION]: '1.0.0',
    [SemanticResourceAttributes.DEPLOYMENT_ENVIRONMENT]: process.env.ENVIRONMENT || 'demo',
  })
);

// Initialize the SDK with automatic instrumentation
// This will automatically instrument Express, HTTP, and other common libraries
const sdk = new NodeSDK({
  resource,
  traceExporter,
  instrumentations: [
    getNodeAutoInstrumentations({
      // Automatically instruments:
      // - HTTP/HTTPS requests
      // - Express routes and middleware
      // - DNS lookups
      // - File system operations (if needed)
      '@opentelemetry/instrumentation-fs': {
        enabled: false, // Disable FS instrumentation to reduce noise
      },
    }),
  ],
});

// Start the SDK before any other code runs
sdk.start();
console.log('OpenTelemetry tracing initialized');

// Graceful shutdown
process.on('SIGTERM', () => {
  sdk.shutdown()
    .then(() => console.log('Tracing terminated'))
    .catch((error) => console.error('Error terminating tracing', error))
    .finally(() => process.exit(0));
});
