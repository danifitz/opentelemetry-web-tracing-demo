/**
 * OpenTelemetry Browser Tracing Configuration
 *
 * This configures automatic instrumentation for the frontend application.
 *
 * Key decisions:
 * 1. WebTracerProvider - Browser-specific tracer implementation
 * 2. Automatic instrumentation for fetch API and XMLHttpRequest
 * 3. Document load instrumentation - tracks page load performance
 * 4. User interaction instrumentation - tracks button clicks and user events
 * 5. OTLP HTTP exporter - sends traces through the backend proxy to avoid CORS
 * 6. Context propagation - ensures frontend and backend traces are linked
 *
 * Architecture note:
 * Browser cannot send directly to Grafana Alloy due to CORS restrictions.
 * Instead, traces are sent to the backend which forwards them to Alloy.
 * In production, you'd typically use a collector endpoint that handles CORS.
 */

import { trace, context } from '@opentelemetry/api';
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch';
import { XMLHttpRequestInstrumentation } from '@opentelemetry/instrumentation-xml-http-request';
import { DocumentLoadInstrumentation } from '@opentelemetry/instrumentation-document-load';
import { UserInteractionInstrumentation } from '@opentelemetry/instrumentation-user-interaction';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { Resource } from '@opentelemetry/resources';
import { SEMRESATTRS_SERVICE_NAME, SEMRESATTRS_SERVICE_VERSION, SEMRESATTRS_DEPLOYMENT_ENVIRONMENT } from '@opentelemetry/semantic-conventions';
import { W3CTraceContextPropagator } from '@opentelemetry/core';

// grafana faro
import { initializeFaro } from '@grafana/faro-web-sdk';
import { FaroMetaAttributesSpanProcessor, FaroTraceExporter } from '@grafana/faro-web-tracing';

const VERSION = '1.0.0';
const NAME = 'order-frontend';
const COLLECTOR_URL = 'https://faro-collector-prod-eu-west-2.grafana.net/collect/c9909e21c3144fd078532707a1fc6599';
const ENVIRONMENT = 'production';

// Create resource to identify this frontend service
const resource = Resource.default().merge(
  new Resource({
    [SEMRESATTRS_SERVICE_NAME]: NAME,
    [SEMRESATTRS_SERVICE_VERSION]: VERSION,
    [SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: ENVIRONMENT,
  })
);

// initialize faro
const faro = initializeFaro({
  url: COLLECTOR_URL,
  app: {
    name: NAME,
    version: VERSION,
    environment: ENVIRONMENT
  }
});

// Configure OTLP exporter
// Note: Sending to backend API which will proxy to Alloy
// This avoids CORS issues with browser-to-collector communication
// const exporter = new OTLPTraceExporter({
//   url: '/otlp/v1/traces', // Proxied through nginx to alloy:4318
// });

// Create and configure the tracer provider
const provider = new WebTracerProvider({
  resource,
});

// Use BatchSpanProcessor for better performance
// Batches multiple spans before sending to reduce network overhead
// provider.addSpanProcessor(new BatchSpanProcessor(exporter, {
//   maxQueueSize: 100,
//   maxExportBatchSize: 10,
//   scheduledDelayMillis: 500,
// }));

// Use Faro's trace exporter with BatchSpanProcessor for better performance
// Batches multiple spans before sending to reduce network overhead
provider.addSpanProcessor(
  new FaroMetaAttributesSpanProcessor(
    new BatchSpanProcessor(new FaroTraceExporter({ api: faro.api })),
    faro.metas
  )
);

// Register the provider
provider.register({
  // W3C Trace Context propagation ensures trace IDs are passed to backend
  // This links frontend and backend spans into a single distributed trace
  propagator: new W3CTraceContextPropagator(),
});

// Register automatic instrumentations
registerInstrumentations({
  instrumentations: [
    // Instruments fetch() calls - automatically creates spans for API calls
    new FetchInstrumentation({
      propagateTraceHeaderCorsUrls: [/.*/], // Propagate trace context to all URLs
      clearTimingResources: true,
    }),

    // Instruments XMLHttpRequest - for legacy AJAX calls
    new XMLHttpRequestInstrumentation({
      propagateTraceHeaderCorsUrls: [/.*/],
    }),

    // Instruments document load events - tracks page load performance
    // new DocumentLoadInstrumentation(),

    // Instruments user interactions - tracks clicks, form submissions, etc.
    new UserInteractionInstrumentation({
      eventNames: ['click', 'submit'],
    }),
  ],
});

// register OTel with Faro
faro.api.initOTEL(trace, context);

console.log('OpenTelemetry browser tracing initialized');
console.log('Service: order-frontend');
console.log('Exporting to:', '/otlp/v1/traces');

// Export the provider for custom instrumentation
export { provider };
