# Actual Budget Webhook API

A robust, TypeScript-based webhook receiver for [Actual Budget](https://actualbudget.org/) with UpBank integration support.

## Features

- 🔧 **TypeScript** - Full type safety and modern development experience
- 🛡️ **Security** - Helmet, CORS, and input validation
- 📊 **Monitoring** - Structured logging with Winston
- 🧪 **Testing** - Comprehensive test suite with Jest
- 🔄 **CI/CD** - Automated testing and Docker builds
- 🏦 **UpBank Integration** - Process UpBank webhooks automatically
- 📈 **Health Checks** - Built-in health monitoring endpoints
- 🐳 **Docker** - Production-ready containerization

## Quick Start

### Using Docker (Recommended)

```yaml
version: "3"
services:
  actual-rest-api:
    image: ghcr.io/paulcoates/actual-budget-rest-api:latest
    restart: always
    container_name: actual-rest-api
    ports:
      - "8080:8080"
    environment:
      - SERVER_URL=https://actual.yourdomain.com
      - SERVER_PASSWORD=your-actual-password
      - BUDGET_ID=your-budget-sync-id
      # Optional: UpBank integration
      - UPBANK_TOKEN=your-upbank-api-token
      - DEFAULT_ACCOUNT_ID=your-default-account-id
    healthcheck:
      test: ["CMD", "wget", "-q", "--spider", "http://localhost:8080/api/livez"]
      interval: 30s
      timeout: 10s
      retries: 3
```

### Local Development

**Prerequisites**: [mise](https://mise.jdx.dev/) (manages Node.js and project tasks)

1. **Clone and install dependencies:**
   ```bash
   git clone https://github.com/paulcoates/Actual-Budget-Rest-API.git
   cd Actual-Budget-Rest-API
   mise install    # installs Node.js from mise.toml
   mise run install
   ```

2. **Set up environment variables:**
   ```bash
   cp .env.example .env
   # Edit .env with your Actual Budget configuration
   ```

3. **Start development server:**
   ```bash
   mise run dev
   ```

## Configuration

### Required Environment Variables

| Variable | Description |
|----------|-------------|
| `BUDGET_ID` | Your Actual Budget Sync ID (Settings → Advanced → Sync ID) |
| `SERVER_URL` | URL to your Actual Budget server |
| `SERVER_PASSWORD` | Password for your Actual Budget server |

### Optional Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | `8080` |
| `NODE_ENV` | Environment mode | `production` |
| `UPBANK_TOKEN` | UpBank API token for webhook integration | - |
| `UPBANK_WEBHOOK_SECRET` | UpBank webhook signature verification secret | - |
| `DEFAULT_ACCOUNT_ID` | Default account for UpBank transactions | - |
| `UPBANK_ACCOUNT_MAP` | JSON mapping of UpBank account IDs to Actual account IDs | - |
| `UPBANK_ACCOUNT_IDS` | Comma-separated UpBank account IDs to import from. Transactions from any other account are ignored. Leave unset to import from every account | - |
| `UPBANK_VERIFY_WEBHOOK_SIGNATURE` | Verify UpBank webhook signature (set to `false` for local dev only) | `true` |
| `LOG_SENSITIVE_DATA` | Log request bodies and other sensitive data | `false` |
## API Endpoints

### Liveness
```http
GET /api/livez
```

Returns `200` when the Node.js process can answer HTTP requests. Use this for container or Kubernetes liveness checks.

### Readiness
```http
GET /api/readyz
```

Returns `200` only when the Actual Budget API is initialized and has no known runtime errors. Returns `503` when the service is degraded, for example when the budget database has migrations newer than the bundled `@actual-app/api` package supports.

### Health Check
```http
GET /api/healthcheck
```

Returns detailed JSON for humans and monitors, including the bundled `@actual-app/api` version and the last known Actual API error. Uptime Kuma can monitor `$.status == ok` on this endpoint, or monitor `/api/readyz` for a simple HTTP `200` check.

### Manual Transaction Creation
```http
POST /api/transaction
Content-Type: application/json

{
  "account_id": "account-uuid",
  "transaction_date": "2024-01-01T00:00:00.000Z",
  "amount": 1000,
  "payee": "Coffee Shop",
  "notes": "Morning coffee",
  "imported_id": "unique-transaction-id"
}
```

### Get Accounts
```http
GET /api/accounts
```

### UpBank Webhook (if configured)
```http
POST /api/webhook/upbank
Content-Type: application/json
X-Up-Authenticity-Signature: webhook-signature

{
  "data": {
    "type": "webhook-events",
    "attributes": {
      "eventType": "TRANSACTION_CREATED"
    }
  }
}
```

## Development

### Available Scripts

Tasks are defined in `mise.toml` and wrap the npm scripts:

```bash
mise run build          # Build TypeScript to JavaScript
mise run start          # Start production server
mise run dev            # Start development server with hot reload
mise run test           # Run test suite
mise run test:watch     # Run tests in watch mode
mise run test:coverage  # Run tests with coverage report
mise run lint           # Run ESLint
mise run lint:fix       # Fix ESLint issues automatically
mise run type-check     # Run TypeScript type checking
mise run ci             # Run all CI checks (lint, type-check, test)
```

You can also use `npm run <script>` directly if you prefer.

### Project Structure

```
src/
├── __tests__/          # Test files
├── middleware/         # Express middleware
├── routes/            # API route handlers
├── services/          # Business logic services
├── types/             # TypeScript type definitions
├── utils/             # Utility functions
└── index.ts           # Application entry point
```

## Testing

The project includes comprehensive tests covering:

- Unit tests for utilities and services
- Integration tests for API endpoints
- Input validation tests
- Error handling tests

Run tests with coverage:
```bash
mise run test:coverage
```

## UpBank Integration

To enable automatic processing of UpBank transactions:

1. Set up UpBank API access and get your API token
2. Configure the webhook URL in your UpBank developer console
3. Set environment variables:
   ```
   UPBANK_TOKEN=your-api-token
   DEFAULT_ACCOUNT_ID=your-actual-account-id
   ```

The service will automatically:
- Receive UpBank webhook notifications
- Fetch transaction details from UpBank API
- Create corresponding transactions in Actual Budget
- Prevent duplicates using transaction IDs

### Feature Flags

- `UPBANK_VERIFY_WEBHOOK_SIGNATURE` (default `true`): Set to `false` to skip webhook signature verification during local development. Not recommended for production.
- `LOG_SENSITIVE_DATA` (default `false`): Set to `true` to log request bodies and other potentially sensitive data. Not recommended for production.

## Security Considerations

- Always use HTTPS in production
- Keep your API tokens and passwords secure
- Regularly update dependencies
- Monitor logs for suspicious activity
- Keep webhook signature verification enabled in production
- Avoid enabling sensitive logging in production

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes with tests
4. Ensure all tests pass and linting is clean (`mise run ci`)
5. Submit a pull request

## License

MIT License - see LICENSE file for details.

### Example Transaction Request

```bash
curl --location 'http://localhost:8080/api/transaction' \
--header 'Content-Type: application/json' \
--data '{
    "account_id": "9cdea6e3-4770-4b3b-8d32-XXXXXX",
    "transaction_date": "2024-04-09",
    "amount": -4499,
    "payee": "Temu",
    "notes": "",
    "imported_id": "29eb97e0-1d23-4440-8b89-XXXXXX"
}'
```
