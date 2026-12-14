import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Loader2, Building2, Eye, EyeOff, FileCheck } from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BRAND_LOGO_MASTER, BRAND_LOGO_ON_DARK } from "@/lib/brandAssets";
import { getCachedUserCountry } from "@/lib/geolocation";
import { COMMON_COUNTRIES } from "@shared/countryUtils";
import { MIN_PASSWORD_LENGTH } from "@shared/passwordPolicy";
import { formGrid2 } from "@/lib/responsive";

function registerModeFromUrl(path: string, search: string): boolean {
  if (path === "/register") return true;
  const mode = new URLSearchParams(search).get("mode");
  return mode === "register";
}

export default function Auth() {
  const [location, navigate] = useLocation();
  const searchParams = useSearch();
  const [isLogin, setIsLogin] = useState(
    () => !registerModeFromUrl(location.split("?")[0], searchParams),
  );
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const { loginMutation, registerMutation, user } = useAuth();
  const { toast } = useToast();

  // Keep form mode in sync when arriving via /register
  useEffect(() => {
    const path = location.split("?")[0];
    setIsLogin(!registerModeFromUrl(path, searchParams));
  }, [location, searchParams]);
  
  // Get return URL from query parameters
  const urlParams = new URLSearchParams(searchParams);
  const returnUrl = urlParams.get("returnUrl");

  const switchToRegister = () => {
    setIsLogin(false);
    setLoginErrors({});
    setRegisterErrors({});
    const q = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : "";
    navigate(`/register${q}`);
  };

  const switchToLogin = () => {
    setIsLogin(true);
    setLoginErrors({});
    setRegisterErrors({});
    const q = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : "";
    navigate(`/auth${q}`);
  };

  // Login form state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Registration form state
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [countryCode, setCountryCode] = useState("GB");
  const [referralCode, setReferralCode] = useState(() => {
    try {
      return (new URLSearchParams(searchParams).get("ref") || "").trim().toUpperCase();
    } catch {
      return "";
    }
  });
  const [registerErrors, setRegisterErrors] = useState<Record<string, string>>({});
  const [loginErrors, setLoginErrors] = useState<Record<string, string>>({});

  // Prefill referral code if user lands with ?ref= after mount / navigation
  useEffect(() => {
    const fromUrl = (new URLSearchParams(searchParams).get("ref") || "").trim().toUpperCase();
    if (fromUrl) setReferralCode(fromUrl);
  }, [searchParams]);

  // Auto-detect country on component mount
  useEffect(() => {
    getCachedUserCountry().then((result) => {
      if (result?.countryCode) {
        // Validate detected country is in our supported list
        const isSupported = COMMON_COUNTRIES.some(c => c.code === result.countryCode);
        if (isSupported) {
          setCountryCode(result.countryCode);
        } else {
          console.warn(`Detected country ${result.countryCode} not in supported list, using GB`);
          setCountryCode("GB");
        }
      }
    }).catch((error) => {
      console.error("Failed to detect country, using default GB:", error);
      setCountryCode("GB");
    });
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    const trimmedEmail = loginEmail.trim();
    if (!trimmedEmail) errors.email = "Email is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = "Enter a valid email address";
    }
    if (!loginPassword) errors.password = "Password is required";
    setLoginErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast({
        variant: "destructive",
        title: "Missing details",
        description: "Please fill in all fields",
      });
      return;
    }

    try {
      const result = await loginMutation.mutateAsync({
        email: trimmedEmail,
        password: loginPassword,
      });
      
      if (result) {
        // Redirect to return URL if provided
        if (returnUrl) {
          window.location.href = decodeURIComponent(returnUrl);
          return;
        }
        
        // Clerks → inspections; maintenance admins → maintenance; others → dashboard
        const redirectPath =
          result.role === "clerk"
            ? "/inspections"
            : result.role === "maintenance_admin"
              ? "/maintenance"
              : "/dashboard";
        // Use window.location for reliable redirect after login
        window.location.href = redirectPath;
      }
    } catch (error) {
      // Error is already handled by useAuth's onError, but we catch here to prevent unhandled rejection
      console.error("Login error:", error);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();

    const trimmed = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim(),
      companyName: companyName.trim(),
      countryCode: countryCode.trim(),
      password,
      confirmPassword,
    };

    const errors: Record<string, string> = {};
    if (!trimmed.firstName) errors.firstName = "First name is required";
    if (!trimmed.lastName) errors.lastName = "Last name is required";
    if (!trimmed.email) errors.email = "Email is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed.email)) {
      errors.email = "Enter a valid email address";
    }
    if (!trimmed.companyName) errors.companyName = "Company name is required";
    if (!trimmed.countryCode || trimmed.countryCode.length !== 2) {
      errors.countryCode = "Country is required";
    }
    if (!trimmed.password) errors.password = "Password is required";
    else if (trimmed.password.length < MIN_PASSWORD_LENGTH) {
      errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
    }
    if (!trimmed.confirmPassword) errors.confirmPassword = "Confirm your password";
    else if (trimmed.password !== trimmed.confirmPassword) {
      errors.confirmPassword = "Passwords don't match";
    }

    setRegisterErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast({
        variant: "destructive",
        title: "Missing details",
        description: "Please complete all required fields",
      });
      return;
    }

    try {
      const result = await registerMutation.mutateAsync({
        firstName: trimmed.firstName,
        lastName: trimmed.lastName,
        email: trimmed.email,
        companyName: trimmed.companyName,
        password: trimmed.password,
        countryCode: trimmed.countryCode,
        role: "owner", // All self-registrations are owners
        referralCode: referralCode.trim() || undefined,
      });

      if (result) {
        // Redirect to return URL if provided, otherwise go to dashboard
        const redirectPath = returnUrl ? decodeURIComponent(returnUrl) : "/dashboard";
        // Use window.location for reliable redirect after registration
        window.location.href = redirectPath;
      }
    } catch (error) {
      // Error is already handled by useAuth's onError, but we catch here to prevent unhandled rejection
      console.error("Registration error:", error);
    }
  }

  if (user) {
    navigate("/dashboard");
    return null;
  }

  return (
    <div className="flex min-h-dvh lg:h-dvh">
      {/* Left Column - Form */}
      <div className="flex flex-1 items-start justify-center overflow-y-auto max-h-dvh p-4 md:p-8 bg-background">
        <div className="w-full max-w-lg py-4 sm:py-8">
          {/* Logo above card */}
          <div className="flex justify-center mb-6 sm:mb-8">
            <img src={BRAND_LOGO_MASTER} alt="Inspect360" className="h-12 sm:h-14 w-auto object-contain" />
          </div>
          
          <Card className="surface-glass surface-glass-hover shadow-card">
            <CardHeader className="space-y-2 pb-6">
              <CardTitle className="text-2xl font-bold text-center tracking-tight">
                {isLogin ? "Welcome back" : "Create account"}
              </CardTitle>
              <CardDescription className="text-center text-base text-muted-foreground">
                {isLogin
                  ? "Sign in to your Inspect360 account."
                  : "Create your Inspect360 account to get started."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isLogin ? (
                <form onSubmit={handleLogin} className="space-y-4" noValidate>
                  <div className="space-y-2">
                    <Label htmlFor="login-email" className="font-semibold">Email address</Label>
                    <Input
                      id="login-email"
                      type="email"
                      placeholder="Enter your email address"
                      value={loginEmail}
                      onChange={(e) => {
                        setLoginEmail(e.target.value);
                        if (loginErrors.email) {
                          setLoginErrors((prev) => ({ ...prev, email: "" }));
                        }
                      }}
                      required
                      aria-invalid={Boolean(loginErrors.email)}
                      disabled={loginMutation.isPending}
                      data-testid="input-email"
                    />
                    {loginErrors.email ? (
                      <p className="text-sm text-destructive">{loginErrors.email}</p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="login-password" className="font-semibold">Password</Label>
                    <div className="relative">
                      <Input
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        placeholder="Enter your password"
                        value={loginPassword}
                        onChange={(e) => {
                          setLoginPassword(e.target.value);
                          if (loginErrors.password) {
                            setLoginErrors((prev) => ({ ...prev, password: "" }));
                          }
                        }}
                        required
                        aria-invalid={Boolean(loginErrors.password)}
                        disabled={loginMutation.isPending}
                        data-testid="input-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        data-testid="button-toggle-password"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {loginErrors.password ? (
                      <p className="text-sm text-destructive">{loginErrors.password}</p>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      className="text-sm text-primary hover:underline transition-all"
                      onClick={() => navigate("/forgot-password")}
                      data-testid="button-forgot-password"
                    >
                      Forgot password?
                    </button>
                  </div>

                  <Button
                    type="submit"
                    className="w-full h-11 font-medium"
                    disabled={loginMutation.isPending}
                    data-testid="button-login"
                  >
                    {loginMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Sign in
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="space-y-4" noValidate>
                  <div className={formGrid2}>
                    <div className="space-y-2">
                      <Label htmlFor="first-name">First name</Label>
                      <Input
                        id="first-name"
                        type="text"
                        placeholder="John"
                        value={firstName}
                        onChange={(e) => {
                          setFirstName(e.target.value);
                          if (registerErrors.firstName) {
                            setRegisterErrors((prev) => ({ ...prev, firstName: "" }));
                          }
                        }}
                        required
                        aria-invalid={Boolean(registerErrors.firstName)}
                        disabled={registerMutation.isPending}
                        data-testid="input-first-name"
                      />
                      {registerErrors.firstName ? (
                        <p className="text-sm text-destructive">{registerErrors.firstName}</p>
                      ) : null}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="last-name">Last name</Label>
                      <Input
                        id="last-name"
                        type="text"
                        placeholder="Doe"
                        value={lastName}
                        onChange={(e) => {
                          setLastName(e.target.value);
                          if (registerErrors.lastName) {
                            setRegisterErrors((prev) => ({ ...prev, lastName: "" }));
                          }
                        }}
                        required
                        aria-invalid={Boolean(registerErrors.lastName)}
                        disabled={registerMutation.isPending}
                        data-testid="input-last-name"
                      />
                      {registerErrors.lastName ? (
                        <p className="text-sm text-destructive">{registerErrors.lastName}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="register-email">Email</Label>
                    <Input
                      id="register-email"
                      type="email"
                      placeholder="john@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (registerErrors.email) {
                          setRegisterErrors((prev) => ({ ...prev, email: "" }));
                        }
                      }}
                      required
                      aria-invalid={Boolean(registerErrors.email)}
                      disabled={registerMutation.isPending}
                      data-testid="input-email"
                    />
                    {registerErrors.email ? (
                      <p className="text-sm text-destructive">{registerErrors.email}</p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="company-name">Company Name</Label>
                    <Input
                      id="company-name"
                      type="text"
                      placeholder="Acme Property Management"
                      value={companyName}
                      onChange={(e) => {
                        setCompanyName(e.target.value);
                        if (registerErrors.companyName) {
                          setRegisterErrors((prev) => ({ ...prev, companyName: "" }));
                        }
                      }}
                      required
                      aria-invalid={Boolean(registerErrors.companyName)}
                      disabled={registerMutation.isPending}
                      data-testid="input-register-company-name"
                    />
                    {registerErrors.companyName ? (
                      <p className="text-sm text-destructive">{registerErrors.companyName}</p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="country">Country</Label>
                    <Select
                      value={countryCode}
                      onValueChange={(value) => {
                        setCountryCode(value);
                        if (registerErrors.countryCode) {
                          setRegisterErrors((prev) => ({ ...prev, countryCode: "" }));
                        }
                      }}
                      disabled={registerMutation.isPending}
                      required
                    >
                      <SelectTrigger
                        id="country"
                        data-testid="select-country"
                        aria-invalid={Boolean(registerErrors.countryCode)}
                      >
                        <SelectValue placeholder="Select country" />
                      </SelectTrigger>
                      <SelectContent>
                        {COMMON_COUNTRIES.map((country) => (
                          <SelectItem 
                            key={country.code} 
                            value={country.code}
                            data-testid={`option-country-${country.code}`}
                          >
                            {country.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {registerErrors.countryCode ? (
                      <p className="text-sm text-destructive">{registerErrors.countryCode}</p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="register-password">Password</Label>
                    <div className="relative">
                      <Input
                        id="register-password"
                        type={showPassword ? "text" : "password"}
                        placeholder="Create a strong password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (registerErrors.password) {
                            setRegisterErrors((prev) => ({ ...prev, password: "" }));
                          }
                        }}
                        required
                        minLength={MIN_PASSWORD_LENGTH}
                        aria-invalid={Boolean(registerErrors.password)}
                        disabled={registerMutation.isPending}
                        data-testid="input-register-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        data-testid="button-toggle-password"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {registerErrors.password ? (
                      <p className="text-sm text-destructive">{registerErrors.password}</p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="confirm-password">Confirm Password</Label>
                    <div className="relative">
                      <Input
                        id="confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        placeholder="Confirm your password"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (registerErrors.confirmPassword) {
                            setRegisterErrors((prev) => ({ ...prev, confirmPassword: "" }));
                          }
                        }}
                        required
                        aria-invalid={Boolean(registerErrors.confirmPassword)}
                        disabled={registerMutation.isPending}
                        data-testid="input-confirm-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        data-testid="button-toggle-confirm-password"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {registerErrors.confirmPassword ? (
                      <p className="text-sm text-destructive">{registerErrors.confirmPassword}</p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="referral-code">
                      Referral code{" "}
                      <span className="text-muted-foreground font-normal">(optional)</span>
                    </Label>
                    <Input
                      id="referral-code"
                      type="text"
                      placeholder="Partner code if you have one"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                      disabled={registerMutation.isPending}
                      autoCapitalize="characters"
                      data-testid="input-referral-code"
                    />
                  </div>

                  <Button
                    type="submit"
                    className="w-full h-11 font-medium"
                    disabled={registerMutation.isPending}
                    data-testid="button-register"
                  >
                    {registerMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Create account
                  </Button>
                </form>
              )}

              <div className="pt-2 text-center text-sm text-muted-foreground">
                {isLogin ? (
                  <>
                    New to Inspect360?{" "}
                    <button
                      type="button"
                      className="text-primary hover:underline font-medium transition-all"
                      onClick={switchToRegister}
                      data-testid="button-switch-register"
                    >
                      Create your account
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{" "}
                    <button
                      type="button"
                      className="text-primary hover:underline font-medium transition-all"
                      onClick={switchToLogin}
                      data-testid="button-switch-login"
                    >
                      Sign in
                    </button>
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Right Column - Hero (hidden on mobile/tablet) */}
      <div className="hidden lg:flex flex-1 items-center justify-center p-12 xl:p-16 relative overflow-hidden">
        <div className="absolute inset-0 bg-[hsl(192,55%,18%)]" />
        <div className="absolute inset-0 bg-gradient-to-br from-[hsl(192,50%,22%)] via-[hsl(192,55%,16%)] to-[hsl(200,60%,12%)]" />

        <div className="relative z-10 max-w-lg w-full space-y-10 text-white">
          <div>
            <img src={BRAND_LOGO_ON_DARK} alt="Inspect360" className="h-12 w-auto object-contain" />
          </div>

          <div className="space-y-4">
            <h1 className="font-heading text-4xl xl:text-[2.75rem] font-bold leading-tight tracking-tight">
              See what&apos;s changed.
              <br />
              <span className="text-[hsl(177,70%,62%)]">Know what needs attention.</span>
            </h1>
            <p className="text-base xl:text-lg text-white/75 leading-relaxed max-w-md">
              Bring inspection evidence, repairs and compliance into one view across your property
              portfolio.
            </p>
          </div>

          <div className="divide-y divide-white/15 border-t border-white/15">
            <div className="flex items-start gap-4 py-5">
              <div className="bg-primary/90 p-2.5 rounded-md shrink-0">
                <Eye className="h-5 w-5 text-primary-foreground" />
              </div>
              <div>
                <h3 className="font-heading font-semibold mb-1">Capture condition on site</h3>
                <p className="text-sm text-white/70 leading-relaxed">
                  Use AI to draft inspection notes from photos while the details are fresh.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4 py-5">
              <div className="bg-primary/90 p-2.5 rounded-md shrink-0">
                <Building2 className="h-5 w-5 text-primary-foreground" />
              </div>
              <div>
                <h3 className="font-heading font-semibold mb-1">See what changed between tenancies</h3>
                <p className="text-sm text-white/70 leading-relaxed">
                  Compare check-in and check-out photos side by side to resolve questions about
                  damage.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4 py-5">
              <div className="bg-primary/90 p-2.5 rounded-md shrink-0">
                <FileCheck className="h-5 w-5 text-primary-foreground" />
              </div>
              <div>
                <h3 className="font-heading font-semibold mb-1">Follow up across your portfolio</h3>
                <p className="text-sm text-white/70 leading-relaxed">
                  Raise work orders from inspection findings and see which properties have
                  certificates coming up for renewal.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
