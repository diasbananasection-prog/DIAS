import express, { Express, Request, Response, NextFunction } from "express";
import cors from "cors";
import morgan from "morgan";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { PrismaClient } from "@prisma/client";
import config from "./config";

// Import routes
import { authRouter } from "./routes/authRoutes";
import { dashboardRouter } from "./routes/dashboardRoutes";
import { studentRouter } from "./routes/studentRoutes";

// Initialize
const app: Express = express();
const prisma = new PrismaClient();

// Middleware: Security
app.use(helmet());
app.use(
  cors({
    origin: config.corsOrigin,
    credentials: true,
  })
);

// Middleware: Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
});
app.use(limiter);

// Middleware: Logging
app.use(morgan("combined"));

// Middleware: Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health check endpoint
app.get("/health", (req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "Server is running",
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use("/api/auth", authRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/students", studentRouter);

// TODO: Add remaining routes
// app.use("/api/clearances", clearanceRouter);
// app.use("/api/cards", cardRouter);
// app.use("/api/reports", reportRouter);

// Error handling middleware
app.use(
  (err: any, req: Request, res: Response, next: NextFunction) => {
    console.error("Error:", err);

    const status = err.status || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({
      success: false,
      message,
      ...(config.nodeEnv === "development" && { error: err.stack }),
    });
  }
);

// 404 handler
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

// Start server
const PORT = config.port;

const startServer = async () => {
  try {
    // Test database connection
    await prisma.$connect();
    console.log("✅ Database connection successful");

    app.listen(PORT, () => {
      console.log(`
╔════════════════════════════════════════════════════╗
║  🎓 Examination Clearance Card Generator System   ║
║                                                    ║
║  Server running on: http://localhost:${PORT}      ║
║  Environment: ${config.nodeEnv}                    ║
║  CORS Origin: ${config.corsOrigin}                ║
╚════════════════════════════════════════════════════╝
      `);
    });
  } catch (error) {
    console.error("❌ Failed to start server:", error);
    process.exit(1);
  }
};

// Graceful shutdown
process.on("SIGTERM", async () => {
  console.log("SIGTERM received, shutting down gracefully");
  await prisma.$disconnect();
  process.exit(0);
});

process.on("SIGINT", async () => {
  console.log("SIGINT received, shutting down gracefully");
  await prisma.$disconnect();
  process.exit(0);
});

// Start the application
startServer();

export default app;
