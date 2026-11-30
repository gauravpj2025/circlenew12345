
import { useState } from "react";
import API from "./config/api";

function LocationTest() {
    const [message, setMessage] = useState("");

    const getLocation = () => {

        if (!navigator.geolocation) {
            setMessage("Geolocation is not supported");
            return;
        }

        setMessage("Fetching location...");

        navigator.geolocation.getCurrentPosition(
            async (position) => {

                const latitude = position.coords.latitude;
                const longitude = position.coords.longitude;

                try {
                    const response = await API.put(
                        "/sos/location",
                        {
                            latitude,
                            longitude
                        }
                    );

                    setMessage(response.data.message);

                } catch (error) {
                    console.error("Location test request failed:", error);
                    setMessage(
                        error.response?.data?.message ||
                        error.message ||
                        "Backend connection failed"
                    );
                }
            },

            (_error) => {
                setMessage("Location permission denied or unavailable");
            }
        );
    };

    return (
        <div>
            <h2>Location Test</h2>

            <button onClick={getLocation}>
                Get My Location
            </button>

            <p>{message}</p>
        </div>
    );
}

export default LocationTest;
