import { MotionConfig } from "framer-motion";
import { Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/AppLayout.js";
import { ProtectedRoute } from "./components/ProtectedRoute.js";
import { AdminStudioPage } from "./features/admin/AdminStudioPage.js";
import { AuthPage } from "./features/auth/AuthPage.js";
import { MyBookingsPage } from "./features/bookings/MyBookingsPage.js";
import { DiscoverPage } from "./features/events/DiscoverPage.js";
import { EventDetailsPage } from "./features/events/EventDetailsPage.js";
import { SubmitEventPage } from "./features/events/SubmitEventPage.js";
import { FindFunPage } from "./features/guide/FindFunPage.js";
import { ProfilePage } from "./features/profile/ProfilePage.js";

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<DiscoverPage />} />
          <Route path="find-fun" element={<FindFunPage />} />
          <Route path="map" element={<DiscoverPage />} />
      <Route path="city/:cityName" element={<DiscoverPage />} />
      <Route path="category/:categoryName" element={<DiscoverPage />} />
      <Route path="submit" element={<SubmitEventPage />} />
      <Route path="events/:code" element={<EventDetailsPage />} />
      <Route path="login" element={<AuthPage mode="login" />} />
      <Route path="register" element={<AuthPage mode="register" />} />
      <Route path="my-tickets" element={<ProtectedRoute><MyBookingsPage /></ProtectedRoute>} />
      <Route path="profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
      <Route path="admin" element={<ProtectedRoute admin><AdminStudioPage /></ProtectedRoute>} />
          <Route path="*" element={<div className="empty-state"><h2>Page not found</h2><p>That page isn’t here.</p></div>} />
        </Route>
      </Routes>
    </MotionConfig>
  );
}
