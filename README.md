## Prerequisites

- Node.js (v18+)
- PostgreSQL (v15+)


## Setup

1. Clone the repository
2. Install dependencies: `npm install`
3. Set up the database
4. Set up environment variables
5. Start the development server: `npm run dev`
6. Run tests: `npm run test`

## Database Setup

1. Install PostgreSQL locally:
   ```bash
   brew install postgresql
   brew services start postgresql
   ```

2. Create the database:
   ```bash
   createdb tic_tac_toe_db
   ```

3. Run the schema:
   ```bash
   psql -U $(whoami) -d tic_tac_toe_db -f src/schema.sql
   ```

4. Set up environment variables in `.env`:
   ```env
   DATABASE_URL=postgresql://$(whoami)@localhost:5432/tic_tac_toe_db
   PORT=3000
   ```
