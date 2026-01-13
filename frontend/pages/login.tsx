import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { getGuestData, createGuest } from '../utils/guestStorage';

const baseUrl = process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4000'

const LoginPage = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const router = useRouter();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    // Send a POST request to the login endpoint
    fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
      credentials: 'include', // Include cookies
    })
      .then((response) => response.json())
      .then((data) => {
        if (data.user) {
          // Redirect to the home page if login is successful
          router.push('/');
        } else {
          // Handle login failure
          alert('Login failed. Please try again.');
        }
      })
      .catch((error) => {
        console.error('Error:', error);
      });
  };

  const handlePlayAsGuest = () => {
    const guestData = getGuestData() || createGuest();
    router.push('/');
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-gray-100">
      <h1 className="text-2xl font-bold mb-4">Login</h1>
      <form onSubmit={handleSubmit} className="bg-white p-8 rounded shadow-md">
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
            className="mt-1 p-2 w-full border rounded-md text-black" // Add text-black
            required
            />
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
            className="mt-1 p-2 w-full border rounded-md text-black" // Add text-black
            required
            />
        </div>
        <button type="submit" className="bg-blue-500 text-white p-2 rounded hover:bg-blue-600 w-full">
          Login
        </button>
        <div className="mt-4 text-center text-sm text-gray-600">
          Don&apos;t have an account?{' '}
          <Link href="/register" className="text-blue-500 hover:underline">
            Register here
          </Link>
        </div>
      </form>
      <button
        onClick={handlePlayAsGuest}
        className="mt-4 w-full max-w-sm py-2 bg-gray-600 hover:bg-gray-700 text-white rounded"
      >
        Play as Guest
      </button>
    </div>
  );
};

export default LoginPage;
