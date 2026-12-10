# Feature Specification: Local Docker Support

**Feature Branch**: `004-dockerization`

**Created**: 2026-12-09

**Status**: Draft

**Input**: User description: "Add Docker support to TMX Sun, similar in intent to TMX Mercury, adapted to this Vite static SPA. Preserve existing behavior and production release/deployment constraints."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Run TMX Sun locally in a container (Priority: P1)

As a developer, I want to build and run TMX Sun with Docker Compose so that I can use the production-built host locally without installing or running its development server on my machine.

**Why this priority**: This is the primary purpose of the feature: a repeatable, containerized local run of the existing application.

**Independent Test**: Build and start the Compose service, open `http://localhost:3000`, and verify the host shell and application routes load.

**Acceptance Scenarios**:

1. **Given** Docker and Compose are available, **When** a developer starts the Compose service, **Then** it builds the production static application and makes it available on host port 3000.
2. **Given** the container is running, **When** a browser requests the root page or a known host route directly, **Then** TMX Sun loads with the same navigation and routing behavior as the existing hosted SPA.
3. **Given** the browser visits a Module Federation route, **When** its configured remote is available and compatible, **Then** the host loads that remote using the existing shared React and React DOM singleton contract.

### User Story 2 - Configure remote URLs for a container build (Priority: P2)

As a developer, I want the remote application URLs used by a container build to be clear and configurable at build time so that the resulting local host uses the intended remote environments.

**Why this priority**: Remote URLs are embedded in the host build configuration; users need to know which values apply before building the image.

**Independent Test**: Build with explicit remote URL values and verify the generated host attempts to load those configured remote entries; verify omitted values retain the application's current defaults.

**Acceptance Scenarios**:

1. **Given** remote URL build settings are supplied, **When** the production image is built, **Then** the built application uses those values for its remote entries.
2. **Given** no remote URL overrides are supplied, **When** the production image is built, **Then** it preserves the existing configuration behavior and does not invent remote URLs.

### Edge Cases

- A direct request to a known client-side route must return the SPA entry page rather than a static-file not-found response.
- A request for a path that is neither a known host route nor a static asset must retain the application's existing unknown-route behavior after the SPA entry page loads.
- Missing or unreachable remote applications must not prevent the host's static page from being served; remote loading continues to follow existing runtime behavior.
- Build-time remote configuration must not be presented as runtime container configuration; changing it requires a new production build.
- Starting or stopping the local container must not trigger or alter a release, production deployment, or deployment-gate decision.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The project MUST provide a Docker image build that produces the existing Vite production static application.
- **FR-002**: The running image MUST serve the production static files and return the SPA entry page for client-side routes, while serving existing static assets normally.
- **FR-003**: The project MUST provide a Compose configuration that builds and runs the application with the host's port 3000 mapped to its serving port.
- **FR-004**: The Docker build context MUST exclude `node_modules` and generated build output so these local artifacts are not copied as source inputs.
- **FR-005**: Project documentation MUST explain how to provide the `VITE_REMOTE_TMX_MERCURY_PATH`, `VITE_REMOTE_TMX_MOON_PATH`, and `VITE_REMOTE_TMX_EARTH_PATH` values at build time, and that changing them requires rebuilding the image.
- **FR-006**: The containerized host MUST preserve the existing application routes, shell behavior, static assets, remote configuration semantics, and React/React DOM singleton sharing contract.
- **FR-007**: Docker and Compose support MUST be limited to local containerized use; it MUST NOT create or imply an alternate production deployment path or change release, deployment, or React 19 compatibility-gate behavior.
- **FR-008**: Running the local container MUST NOT bypass or weaken the requirement that every active production remote be compatible with the host's React 19 and React DOM singleton contract before production deployment.

### Scope

- Build and serve TMX Sun's production static SPA in a local container.
- Provide a Compose build/run path available at `http://localhost:3000`.
- Document the build-time remote URL settings and local usage.

### Non-Goals

- Changing the existing release process, production deployment targets, or deployment workflows.
- Enabling, authorizing, or performing production deployment from Docker or Compose.
- Changing remote application deployment, remote URLs, application features, or the React singleton compatibility gate.
- Providing runtime remote URL mutation after the static application has been built.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A developer with Docker and Compose can build and start the local host using the documented procedure and reach it at `http://localhost:3000`.
- **SC-002**: 100% of tested known client-side routes load the SPA entry page on direct navigation and retain their existing application behavior.
- **SC-003**: Builds with explicit remote URL settings use those settings, and builds without overrides preserve current configuration behavior.
- **SC-004**: The documented container workflow makes no production deployment attempt and does not change the result of the existing React 19 deployment gate.

## Assumptions

- TMX Sun remains a Vite-built static SPA whose production output is `dist/`; the container serves that output rather than running the Vite development server.
- The existing `VITE_REMOTE_TMX_MERCURY_PATH`, `VITE_REMOTE_TMX_MOON_PATH`, and `VITE_REMOTE_TMX_EARTH_PATH` settings are build-time values, as used by the current Vite federation configuration.
- Compose is used as a local convenience for building and running one host service; Docker support does not assert that a compatible set of remotes is currently available.
- Existing production deployment behavior and the React 19 singleton gate remain authoritative and unchanged.
