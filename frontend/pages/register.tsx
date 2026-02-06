import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { getGuestData, clearGuestData } from '../utils/guestStorage';

const baseUrl = process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4000';

const RegisterPage = () => {
  const [email, setEmail] = useState('');
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [guestStats, setGuestStats] = useState<any>(null);
  const [keepStats, setKeepStats] = useState(true);
  const router = useRouter();

  useEffect(() => {
    // Check if user is a guest
    const guestData = getGuestData();
    if (guestData) {
      setIsGuest(true);
      setGuestStats({
        guestId: guestData.guestId,  // Include guestId for backend verification
        rating: guestData.rating,
        wins: guestData.wins,
        losses: guestData.losses,
        draws: guestData.draws
      });
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    // Validate username
    const trimmedUserName = userName.trim();
    if (trimmedUserName.length < 3 || trimmedUserName.length > 20) {
      setError('Username must be between 3 and 20 characters');
      return;
    }
    if (!/^[a-zA-Z0-9_]+$/.test(trimmedUserName)) {
      setError('Username can only contain letters, numbers, and underscores');
      return;
    }

    // Validate passwords match
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    // Validate password length
    if (password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }

    try {
      // Choose endpoint based on whether user is guest
      const endpoint = isGuest ? '/register-guest' : '/register';
      const body = isGuest
        ? JSON.stringify({ email, password, userName: trimmedUserName, guestStats: keepStats ? guestStats : null })
        : JSON.stringify({ email, password, userName: trimmedUserName });

      const response = await fetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body,
        credentials: 'include',
      });

      const data = await response.json();

      if (response.ok && data.user) {
        // Clear guest data if converting from guest
        if (isGuest) {
          clearGuestData();
        }

        setSuccess(true);

        // Show success message briefly then redirect to login
        setTimeout(() => {
          router.push('/login');
        }, 2000);
      } else {
        // Handle registration failure
        if (data.code === 11000) {
          setError('This email or username is already taken');
        } else {
          setError(data.message || data.error || 'Registration failed. Please try again.');
        }
      }
    } catch (error) {
      console.error('Error:', error);
      setError('An error occurred. Please try again.');
    }
  };

  if (success) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-gray-100">
        <div className="bg-white p-8 rounded shadow-md text-center">
          <div className="text-green-600 text-5xl mb-4">✓</div>
          <h2 className="text-2xl font-bold mb-2 text-gray-800">Registration Successful!</h2>
          {isGuest && keepStats && (
            <p className="text-gray-600 mb-4">Your guest progress has been saved.</p>
          )}
          {isGuest && !keepStats && (
            <p className="text-gray-600 mb-4">Your account has been created with fresh stats.</p>
          )}
          <p className="text-gray-600">Redirecting to login...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-gray-100">
      <h1 className="text-2xl font-bold mb-4 text-gray-800">
        {isGuest ? 'Save Your Progress' : 'Register'}
      </h1>

      {isGuest && guestStats && (
        <div className="bg-blue-50 border border-blue-200 rounded p-4 mb-4 max-w-md">
          <p className="text-sm text-blue-800 font-semibold mb-2">Your Guest Stats:</p>
          <div className="grid grid-cols-2 gap-2 text-sm text-blue-700">
            <div>Rating: <span className="font-bold">{guestStats.rating}</span></div>
            <div>Wins: <span className="font-bold">{guestStats.wins}</span></div>
            <div>Losses: <span className="font-bold">{guestStats.losses}</span></div>
            <div>Draws: <span className="font-bold">{guestStats.draws}</span></div>
          </div>

          <div className="mt-4 space-y-2">
            <p className="text-xs text-blue-800 font-semibold">What would you like to do?</p>
            <label className="flex items-center cursor-pointer">
              <input
                type="radio"
                name="statsChoice"
                checked={keepStats}
                onChange={() => setKeepStats(true)}
                className="mr-2"
              />
              <span className="text-sm text-blue-700">Keep my current stats</span>
            </label>
            <label className="flex items-center cursor-pointer">
              <input
                type="radio"
                name="statsChoice"
                checked={!keepStats}
                onChange={() => setKeepStats(false)}
                className="mr-2"
              />
              <span className="text-sm text-blue-700">Start fresh with default stats (1000 rating)</span>
            </label>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white p-8 rounded shadow-md w-full max-w-md">
        {error && (
          <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded">
            {error}
          </div>
        )}

        <div className="mb-4">
          <label htmlFor="email" className="block text-sm font-medium text-gray-600">
            Email
          </label>
          <input
            type="email"
            id="email"
            name="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 p-2 w-full border rounded-md text-black"
            required
            autoComplete="email"
          />
        </div>

        <div className="mb-4">
          <label htmlFor="userName" className="block text-sm font-medium text-gray-600">
            Username
          </label>
          <input
            type="text"
            id="userName"
            name="userName"
            value={userName}
            onChange={(e) => setUserName(e.target.value)}
            className="mt-1 p-2 w-full border rounded-md text-black"
            required
            minLength={3}
            maxLength={20}
            autoComplete="username"
          />
          <p className="text-xs text-gray-500 mt-1">3-20 characters, letters, numbers, and underscores only</p>
        </div>

        <div className="mb-4">
          <label htmlFor="password" className="block text-sm font-medium text-gray-600">
            Password
          </label>
          <input
            type="password"
            id="password"
            name="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 p-2 w-full border rounded-md text-black"
            required
            minLength={6}
            autoComplete="new-password"
          />
          <p className="text-xs text-gray-500 mt-1">At least 6 characters</p>
        </div>

        <div className="mb-4">
          <label htmlFor="confirmPassword" className="block text-sm font-medium text-gray-600">
            Confirm Password
          </label>
          <input
            type="password"
            id="confirmPassword"
            name="confirmPassword"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="mt-1 p-2 w-full border rounded-md text-black"
            required
            minLength={6}
            autoComplete="new-password"
          />
        </div>

        <button type="submit" className="bg-blue-500 text-white p-2 rounded hover:bg-blue-600 w-full">
          {isGuest ? 'Save Progress & Register' : 'Register'}
        </button>

        <div className="mt-4 text-center text-sm text-gray-600">
          Already have an account?{' '}
          <Link href="/login" className="text-blue-500 hover:underline">
            Login here
          </Link>
        </div>
      </form>
    </div>
  );
};

export default RegisterPage;
