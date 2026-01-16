/**
 * Order Application Logic
 *
 * Handles form submission and API communication.
 * Demonstrates custom span creation in browser context.
 */

import { trace, SpanStatusCode } from '@opentelemetry/api';

// Get tracer for creating custom spans
const tracer = trace.getTracer('order-frontend-app', '1.0.0');

// API endpoint - points to backend service
const API_URL = window.location.hostname === 'localhost'
  ? 'http://localhost:3000'
  : 'http://backend:3000';

/**
 * Handles the order submission
 * Creates custom spans to track the order flow in the browser
 */
async function handleOrderSubmit(event) {
  event.preventDefault();

  // Start a custom span for the entire order submission flow
  return tracer.startActiveSpan('submitOrder', async (span) => {
    try {
      const button = document.getElementById('orderButton');
      const buttonText = document.getElementById('buttonText');
      const resultDiv = document.getElementById('result');

      // Update UI to show loading state
      button.disabled = true;
      buttonText.innerHTML = 'Processing<span class="loading"></span>';
      resultDiv.style.display = 'none';

      // Get form data
      const formData = {
        customerName: document.getElementById('customerName').value,
        item: document.getElementById('item').value,
        quantity: parseInt(document.getElementById('quantity').value, 10),
      };

      // Add form data as span attributes for better observability
      span.setAttribute('order.customer', formData.customerName);
      span.setAttribute('order.item', formData.item);
      span.setAttribute('order.quantity', formData.quantity);

      // Make API call - automatically instrumented by FetchInstrumentation
      // The fetch span will be a child of this submitOrder span
      // Trace context is automatically propagated to the backend via headers
      const response = await fetch(`${API_URL}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json();

      // Record the response status
      span.setAttribute('http.status_code', response.status);
      span.setAttribute('order.success', data.success);

      if (data.success) {
        span.setAttribute('order.id', data.orderId);
        span.setStatus({ code: SpanStatusCode.OK });

        // Show success message
        resultDiv.className = 'result success';
        resultDiv.innerHTML = `
          <strong>Success!</strong><br>
          ${data.message}<br>
          <strong>Order ID:</strong> ${data.orderId}
          <div class="trace-info">
            ✓ This request has been traced end-to-end<br>
            ✓ Check Grafana to see the distributed trace
          </div>
        `;
      } else {
        throw new Error(data.error || 'Order failed');
      }

    } catch (error) {
      console.error('Order error:', error);

      // Record the error in the span
      span.recordException(error);
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: error.message
      });

      // Show error message
      const resultDiv = document.getElementById('result');
      resultDiv.className = 'result error';
      resultDiv.innerHTML = `
        <strong>Error!</strong><br>
        ${error.message}
        <div class="trace-info">
          ⚠ This error has been recorded in the trace<br>
          Check Grafana to see the error details
        </div>
      `;
    } finally {
      // Restore button state
      const button = document.getElementById('orderButton');
      const buttonText = document.getElementById('buttonText');
      button.disabled = false;
      buttonText.textContent = 'Order Now';

      // End the span
      span.end();
    }
  });
}

// Attach event listener when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('orderForm');
  form.addEventListener('submit', handleOrderSubmit);

  console.log('Order app initialized');
  console.log('API URL:', API_URL);
});
