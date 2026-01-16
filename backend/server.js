/**
 * Order API Backend Server
 *
 * A simple Express API that processes order requests.
 * Demonstrates OpenTelemetry distributed tracing with custom spans.
 *
 * Key features:
 * - Automatic instrumentation via tracing.js (loaded with -r flag)
 * - Custom spans for business logic
 * - CORS enabled for frontend access
 * - Simulated processing delays to make traces more visible
 */

const express = require('express');
const cors = require('cors');
const { trace, SpanStatusCode } = require('@opentelemetry/api');

const app = express();
const PORT = process.env.PORT || 3000;

// Enable CORS for frontend access
app.use(cors());
app.use(express.json());

// Get tracer for creating custom spans
// The tracer is automatically configured by the SDK in tracing.js
const tracer = trace.getTracer('order-backend-service', '1.0.0');

/**
 * Simulates order validation
 * Creates a custom span to track this business logic operation
 */
async function validateOrder(orderData) {
  // Create a custom span for this operation
  // This appears as a child span in the trace, showing validation time
  return tracer.startActiveSpan('validateOrder', async (span) => {
    try {
      span.setAttribute('order.item', orderData.item);
      span.setAttribute('order.quantity', orderData.quantity);

      // Simulate validation work
      await new Promise(resolve => setTimeout(resolve, 100));

      // Add validation result as span attribute
      const isValid = orderData.quantity > 0 && orderData.quantity <= 100;
      span.setAttribute('validation.result', isValid);

      if (!isValid) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: 'Invalid quantity' });
        throw new Error('Invalid order quantity');
      }

      span.setStatus({ code: SpanStatusCode.OK });
      return true;
    } catch (error) {
      span.recordException(error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
      throw error;
    } finally {
      span.end();
    }
  });
}

/**
 * Simulates order processing
 * Another custom span to show processing time in traces
 */
async function processOrder(orderData) {
  return tracer.startActiveSpan('processOrder', async (span) => {
    try {
      span.setAttribute('order.item', orderData.item);

      // Simulate processing work (database write, payment processing, etc.)
      await new Promise(resolve => setTimeout(resolve, 200));

      const orderId = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      span.setAttribute('order.id', orderId);
      span.setStatus({ code: SpanStatusCode.OK });

      return orderId;
    } catch (error) {
      span.recordException(error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
      throw error;
    } finally {
      span.end();
    }
  });
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'healthy', service: 'order-backend' });
});

/**
 * POST /api/orders
 *
 * Main order endpoint - automatically instrumented by OTEL
 * The HTTP instrumentation creates the root span automatically
 * Our custom spans appear as children of this root span
 */
app.post('/api/orders', async (req, res) => {
  const span = trace.getActiveSpan();

  try {
    const orderData = {
      item: req.body.item || 'Default Product',
      quantity: req.body.quantity || 1,
      customerName: req.body.customerName || 'Anonymous',
    };

    // Add custom attributes to the HTTP span
    if (span) {
      span.setAttribute('http.route', '/api/orders');
      span.setAttribute('order.customer', orderData.customerName);
    }

    // Validate and process the order
    // These calls create child spans in the trace
    await validateOrder(orderData);
    const orderId = await processOrder(orderData);

    // Return success response
    res.json({
      success: true,
      orderId,
      message: `Order placed successfully for ${orderData.item}`,
      item: orderData.item,
      quantity: orderData.quantity,
      timestamp: new Date().toISOString(),
    });

    if (span) {
      span.setStatus({ code: SpanStatusCode.OK });
    }
  } catch (error) {
    console.error('Order processing error:', error);

    if (span) {
      span.recordException(error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
    }

    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

app.listen(PORT, () => {
  console.log(`Order API listening on port ${PORT}`);
  console.log(`OTLP endpoint: ${process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://alloy:4318/v1/traces'}`);
});
