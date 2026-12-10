# ProctorAI – AI-Assisted Online Examination Proctoring System

ProctorAI is a web-based online examination platform designed to support secure digital assessments through automated monitoring, browser activity tracking, and AI-assisted proctoring.

The platform provides separate interfaces for Administrators, Teachers, and Students. Teachers can create and manage examinations, while students can participate in assigned assessments under browser and webcam-based monitoring.

---

## 1. Project Overview

ProctorAI combines a MERN-based web application with browser-side monitoring and AI-assisted detection to help identify potentially suspicious activities during online examinations.

The system uses a React frontend, Node.js and Express backend, and MongoDB database. Face detection and phone detection are performed on the client side during examination sessions.

### Key Objectives

- Provide a centralized online examination platform.
- Support role-based access for Admins, Teachers, and Students.
- Monitor examination sessions through browser events and webcam-based detection.
- Record suspicious activities as examination violations.
- Generate examination results and violation reports.
- Support cloud deployment and remote accessibility.

---

## 2. Technology Stack

| Component | Technology |
|---|---|
| Frontend | React.js, Vite |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas |
| ODM | Mongoose |
| Authentication | JWT |
| Password Security | bcrypt |
| Face Detection | face-api.js |
| Object Detection | YOLO ONNX Runtime |
| API Communication | Axios |
| Frontend Deployment | Vercel |
| Backend Deployment | Render |
| Version Control | Git and GitHub |

---

## 3. System Roles

### Administrator
The Administrator is responsible for platform-level administration.

Planned Admin capabilities include:

- Secure initial Admin account provisioning.
- Access to the dedicated Admin dashboard.
- Monitoring backend and database health.
- Viewing platform statistics.
- Monitoring examination activity and violation statistics.
- Viewing system events and operational errors.
- Managing user accounts (subject to implementation).

### Teacher

Teachers can:

- Create and manage examinations.
- Add multiple-choice questions.
- Configure examination settings.
- Select permitted students.
- Monitor examination submissions.
- Review examination results and violations.

### Student

Students can:

- Register and sign in.
- View assigned examinations.
- Attempt examinations.
- Participate in webcam-monitored assessments.
- View examination results where enabled.

---

## 4. Proctoring Features

### Browser Activity Monitoring

The platform monitors selected browser activities during examinations.

Implemented event-monitoring mechanisms include:

- Tab switching using `visibilitychange`.
- Browser focus loss using `window.blur`.
- Fullscreen exit detection using `fullscreenchange`.
- Right-click detection.
- Copy and paste attempt detection.

### Face Detection

The system uses face-api.js to monitor webcam input.

Detection capabilities include:

- No-face detection.
- Multiple-face detection.
- Periodic webcam-based face checks.
- Violation logging when configured detection conditions are triggered.

### Phone Detection

The platform includes YOLO-based object detection for identifying mobile-phone presence during examination sessions.

Detection runs in the browser using the configured ONNX model.

### Violation Management

The backend records examination violations associated with student submissions.

Supported violation categories include:

- Tab switching.
- Fullscreen exit.
- No face detected.
- Multiple faces detected.
- Copy/paste attempts.
- Right-click attempts.
- Window blur.
- Noise detection.
- Device disconnection.
- Phone detection.

Violation records are associated with examination submissions and can be reviewed by authorized users.

---

## 5. Backend Violation Scoring

The backend calculates a violation indicator using configured violation severity weights.

The general procedure is:

1. Retrieve violation records associated with a submission.
2. Map each violation's severity to its configured weight.
3. Calculate the aggregate violation score.
4. Cap the resulting score at 100.
5. Set the review flag when the indicator reaches the configured threshold.
6. Apply the examination's automatic-submission rule independently when its violation limit is reached and automatic submission is enabled.

The violation indicator is intended to support review and should not be treated as conclusive proof of academic misconduct.

---

## 6. Project Architecture

```text
ProctorAI
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── pages/
│   │   ├── services/
│   │   └── App.jsx
│   └── package.json
│
├── backend/
│   ├── config/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── server.js
│   └── package.json
│
└── README.md
```

The frontend communicates with the Express backend through REST APIs. The backend handles authentication, examination management, submissions, violation records, and database operations.

---

## 7. Local Development Setup

### Prerequisites

Install the following:

- Node.js and npm.
- Git.
- Visual Studio Code.
- MongoDB Atlas account.

### Step 1: Clone the Repository

```bash
git clone https://github.com/mohammedahtesham02/ProctorAI-Online-Exam-Proctoring-System.git
```

Navigate into the project:

```bash
cd ProctorAI-Online-Exam-Proctoring-System
```

### Step 2: Configure the Backend

```bash
cd backend
npm install
```

Create a `.env` file inside the backend directory.

```env
PORT=5000

MONGO_URI=your_mongodb_atlas_connection_string

JWT_SECRET=your_secure_jwt_secret
```

Add any other environment variables required by the current backend configuration.

**MongoDB Atlas configuration:**

1. Open MongoDB Atlas.
2. Select your development database or create a separate development database.
3. Configure Network Access to allow your development machine.
4. Copy the database connection string.
5. Add it to the backend `.env` file.

Never commit `.env` files or database credentials to GitHub.

### Step 3: Start the Backend

```bash
npm run dev
```

If the project does not define a development script, use its configured start command.

The backend should be available at:

```text
http://localhost:5000
```

### Step 4: Configure the Frontend

Open another terminal:

```bash
cd frontend
npm install
```

Create a `.env` file inside the frontend directory:

```env
VITE_API_URL=http://localhost:5000/api
```

This directs the local frontend to the local backend rather than the production Render service.

### Step 5: Start the Frontend

```bash
npm run dev
```

The frontend should be available at:

```text
http://localhost:5173
```

---

## 8. Environment Configuration

### Local Development

Frontend:

```env
VITE_API_URL=http://localhost:5000/api
```

Backend:

```env
PORT=5000
MONGO_URI=your_development_database_uri
JWT_SECRET=your_development_secret
```

### Production Deployment

The production frontend uses the deployed Render backend:

```env
VITE_API_URL=https://proctorai-backend-e6bx.onrender.com/api
```

Production backend environment variables must be configured separately through the Render dashboard.

Do not use production credentials in local development.

---

## 9. Deployment

### Frontend – Vercel

The React frontend is deployed using Vercel.

Deployment configuration:

- Connect the GitHub repository.
- Set the frontend root directory to `frontend`.
- Configure the production `VITE_API_URL`.
- Build command: `npm run build`.
- Deploy the application.

### Backend – Render

The Express backend is deployed using Render.

Deployment configuration:

- Connect the GitHub repository.
- Set the backend root directory to `backend`.
- Configure the build and start commands according to `package.json`.
- Add production environment variables.
- Configure the MongoDB Atlas production connection.
- Deploy the backend.

### Deployment URLs

**Frontend:**

https://proctor-ai-online-exam-proctoring-s.vercel.app/

**Backend:**

https://proctorai-backend-e6bx.onrender.com

---

## 10. Planned Admin and System Monitoring Enhancements

The following features are planned for the next development phase.

### Secure Default Admin Account

- Provision the initial Admin account through a secure backend bootstrap process.
- Store initial credentials in environment variables.
- Prevent public registration with the Admin role.
- Ensure repeated backend restarts do not create duplicate Admin accounts or reset existing credentials.
- Retain the existing login mechanism.

### Dedicated Admin Dashboard

The Admin dashboard will provide:

- Backend service status.
- MongoDB connectivity status.
- Server uptime.
- API response time.
- Total registered users.
- Examination statistics.
- Submission statistics.
- Violation statistics.
- Recent system activity.

### Health Monitoring

Planned endpoints:

| Endpoint | Description |
|---|---|
| `GET /api/health` | Basic backend health |
| `GET /api/admin/health` | Detailed system diagnostics |
| `GET /api/admin/overview` | Platform statistics |
| `GET /api/admin/activity` | Recent examination activity |
| `GET /api/admin/logs` | Recent application events and errors |

Detailed monitoring endpoints will require Admin authentication and authorization.

### Proctoring Telemetry

A later enhancement may report browser-side monitoring status, including:

- Webcam availability.
- Face detection loop status.
- YOLO detection loop status.
- Last successful detection timestamp.
- Device disconnection and recovery events.

Client-reported telemetry will be treated as operational information rather than independently verified evidence.

---

## 11. Testing Strategy

Before production deployment, the following should be tested:

### Authentication
- Admin login.
- Teacher login.
- Student login.
- Invalid credentials.
- Role-based access restrictions.
- Rejection of unauthorized Admin registration.

### Examination Management
- Examination creation.
- Question management.
- Student assignment.
- Examination participation.
- Submission processing.
- Result generation.

### Proctoring
- Fullscreen exit.
- Tab switching.
- Face absence.
- Multiple-face detection.
- Phone detection.
- Violation logging.
- Automatic submission rules.

### Monitoring
- Backend health endpoint.
- MongoDB connectivity.
- Admin dashboard statistics.
- Protected Admin endpoints.
- Error handling and logging.

All new changes should first be tested locally before being merged into the production branch.

---

## 12. Security Considerations

- Use JWT-based authentication.
- Hash passwords using bcrypt.
- Enforce authorization on the backend.
- Restrict public registration to permitted roles.
- Protect Admin-specific APIs.
- Store credentials in environment variables.
- Never expose MongoDB connection strings or JWT secrets.
- Validate examination and submission ownership.
- Avoid exposing sensitive system diagnostics publicly.

---

## 13. Future Enhancements

Potential future improvements include:

- Advanced Admin analytics.
- Improved monitoring and alerting.
- More robust detection performance.
- Enhanced examination reports.
- Audit trails for administrative operations.
- Improved browser and device compatibility.
- Performance optimization for concurrent examination sessions.

---

## 14. Project Repository

GitHub:

https://github.com/mohammedahtesham02/ProctorAI-Online-Exam-Proctoring-System

ProctorAI aims to provide an accessible, scalable, and AI-assisted online examination platform by combining web technologies, browser activity monitoring, and automated detection mechanisms.

**Note:** Features identified as planned enhancements must be implemented and tested before being described as operational capabilities in a release announcement or project evaluation.