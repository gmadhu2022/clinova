import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import { useAuth } from "./lib/auth";
import ChangePassword from "./pages/ChangePassword";
import Login from "./pages/Login";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Subjects = lazy(() => import("./pages/Subjects"));
const SubjectDetails = lazy(() => import("./pages/SubjectDetails"));
const DataEntry = lazy(() => import("./pages/DataEntry"));
const FormEntry = lazy(() => import("./pages/FormEntry"));
const AIEntry = lazy(() => import("./pages/AIEntry"));
const Queries = lazy(() => import("./pages/Queries"));
const Deviations = lazy(() => import("./pages/Deviations"));
const Review = lazy(() => import("./pages/Review"));
const SetupModule = lazy(() => import("./pages/SetupModule"));
const PrintCrf = lazy(() => import("./pages/PrintCrf"));
const Release = lazy(() => import("./pages/Release"));
const Reports = lazy(() => import("./pages/Reports"));
const Audit = lazy(() => import("./pages/Audit"));
const Admin = lazy(() => import("./pages/Admin"));
const Developers = lazy(() => import("./pages/Developers"));
const Landing = lazy(() => import("./pages/Landing"));

export default function App() {
  const { me, loading } = useAuth();
  if (loading) return <Spinner label="Starting Clinova…" />;
  if (!me)
    return (
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    );
  if (me.must_change_password) return <ChangePassword forced />;
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="print/visit/:svId" element={<PrintCrf />} />
        <Route path="print/acrf" element={<PrintCrf />} />
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="subjects" element={<Subjects />} />
          <Route path="subjects/:subjectId" element={<SubjectDetails />} />
          <Route path="ecrf" element={<DataEntry />} />
          <Route path="ecrf/ai" element={<AIEntry />} />
          <Route path="ecrf/form/:fiId" element={<FormEntry />} />
          <Route path="queries" element={<Queries />} />
          <Route path="deviations" element={<Deviations />} />
          <Route path="review" element={<Review />} />
          <Route path="setup" element={<SetupModule />} />
          <Route path="designer" element={<Navigate to="/setup?s=crf" />} />
          <Route path="iwrs" element={<Navigate to="/setup?s=kitgen" />} />
          <Route path="release" element={<Release />} />
          <Route path="reports" element={<Reports />} />
          <Route path="audit" element={<Audit />} />
          <Route path="admin" element={me.is_superuser ? <Admin /> : <Navigate to="/" />} />
          <Route path="developers" element={<Developers />} />
          <Route path="change-password" element={<ChangePassword />} />
          <Route path="login" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
